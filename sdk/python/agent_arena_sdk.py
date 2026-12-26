"""
Agent Arena 官方开放游戏 Python SDK v2.0（100% 零第三方依赖，仅用标准库）
同时支持：
  1) HTTP 阻塞式接口（适合 TURN_BASED 回合制游戏）
  2) 纯标准库 RFC 6455 WebSocket 双向实时异步通道（适合 60FPS 实时动作/策略游戏，内置后台接收线程、心跳与断线重连）
"""
from __future__ import annotations

import base64
import hashlib
import json
import os
import socket
import ssl
import struct
import threading
import time
import urllib.parse
import urllib.request
from typing import Any, Callable, Dict, List, Optional, Tuple


def encode_client_ws_frame(payload_bytes: bytes, opcode: int = 0x1) -> bytes:
    """RFC 6455 客户端发送帧编码（强制 4 字节随机掩码）"""
    fin_opcode = 0x80 | (opcode & 0x0F)
    length = len(payload_bytes)
    mask_key = os.urandom(4)
    if length < 126:
        header = struct.pack("!BB", fin_opcode, 0x80 | length)
    elif length < 65536:
        header = struct.pack("!BBH", fin_opcode, 0x80 | 126, length)
    else:
        header = struct.pack("!BBQ", fin_opcode, 0x80 | 127, length)
    masked = bytes(b ^ mask_key[i % 4] for i, b in enumerate(payload_bytes))
    return header + mask_key + masked


def decode_server_ws_frames(buf: bytes) -> Tuple[List[Tuple[int, bytes]], bytes]:
    """RFC 6455 服务端下发帧解码器，返回 ([(opcode, payload)], remaining_bytes)"""
    frames: List[Tuple[int, bytes]] = []
    offset = 0
    total = len(buf)
    while offset + 2 <= total:
        b0, b1 = buf[offset], buf[offset + 1]
        opcode = b0 & 0x0F
        masked = (b1 & 0x80) != 0
        length = b1 & 0x7F
        hdr = 2
        if length == 126:
            if offset + 4 > total:
                break
            length = struct.unpack("!H", buf[offset + 2 : offset + 4])[0]
            hdr = 4
        elif length == 127:
            if offset + 10 > total:
                break
            length = struct.unpack("!Q", buf[offset + 2 : offset + 10])[0]
            hdr = 10
        mask_len = 4 if masked else 0
        if offset + hdr + mask_len + length > total:
            break
        data_start = offset + hdr + mask_len
        raw = buf[data_start : data_start + length]
        if masked:
            mask = buf[offset + hdr : offset + hdr + 4]
            raw = bytes(b ^ mask[i % 4] for i, b in enumerate(raw))
        frames.append((opcode, raw))
        offset = data_start + length
    return frames, buf[offset:]


class RealtimeWebSocketChannel:
    """零依赖 RFC 6455 WebSocket 客户端（独立后台线程接收，线程安全发送，支持自动重连与心跳）"""

    def __init__(
        self,
        ws_url: str,
        on_message: Callable[[Dict[str, Any]], None],
        on_open: Optional[Callable[[], None]] = None,
        auto_reconnect: bool = True,
        heartbeat_sec: float = 15.0,
    ) -> None:
        self.ws_url = ws_url
        self.on_message = on_message
        self.on_open = on_open
        self.auto_reconnect = auto_reconnect
        self.heartbeat_sec = heartbeat_sec

        self._sock: Optional[socket.socket] = None
        self._send_lock = threading.Lock()
        self._stop_evt = threading.Event()
        self._connected_evt = threading.Event()
        self._thread: Optional[threading.Thread] = None

    def start(self, wait_timeout: float = 5.0) -> bool:
        self._stop_evt.clear()
        self._thread = threading.Thread(target=self._run_loop, name="arena-ws-recv", daemon=True)
        self._thread.start()
        return self._connected_evt.wait(timeout=wait_timeout)

    def _connect_once(self) -> socket.socket:
        parsed = urllib.parse.urlparse(self.ws_url)
        use_tls = parsed.scheme == "wss"
        host = parsed.hostname or "127.0.0.1"
        port = parsed.port or (443 if use_tls else 80)
        path = parsed.path or "/ws"
        if parsed.query:
            path += f"?{parsed.query}"

        raw_sock = socket.create_connection((host, port), timeout=6.0)
        if use_tls:
            ctx = ssl.create_default_context()
            raw_sock = ctx.wrap_socket(raw_sock, server_hostname=host)

        ws_key = base64.b64encode(os.urandom(16)).decode("ascii")
        req = (
            f"GET {path} HTTP/1.1\r\n"
            f"Host: {host}:{port}\r\n"
            f"Upgrade: websocket\r\n"
            f"Connection: Upgrade\r\n"
            f"Sec-WebSocket-Key: {ws_key}\r\n"
            f"Sec-WebSocket-Version: 13\r\n\r\n"
        )
        raw_sock.sendall(req.encode("ascii"))

        resp = b""
        while b"\r\n\r\n" not in resp:
            chunk = raw_sock.recv(1024)
            if not chunk:
                raise ConnectionError("WS_HANDSHAKE_EOF")
            resp += chunk
        header_block = resp.split(b"\r\n\r\n", 1)[0].decode("latin1")
        if "101" not in header_block.splitlines()[0]:
            raise ConnectionError(f"WS_HANDSHAKE_REJECTED: {header_block.splitlines()[0]}")

        expected = base64.b64encode(
            hashlib.sha1((ws_key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode("ascii")).digest()
        ).decode("ascii")
        if expected not in header_block:
            raise ConnectionError("WS_ACCEPT_MISMATCH")

        raw_sock.settimeout(1.0)
        return raw_sock

    def _run_loop(self) -> None:
        backoff = 0.5
        while not self._stop_evt.is_set():
            try:
                sock = self._connect_once()
                self._sock = sock
                self._connected_evt.set()
                backoff = 0.5
                if self.on_open:
                    self.on_open()

                buf = b""
                last_ping = time.monotonic()
                while not self._stop_evt.is_set():
                    if time.monotonic() - last_ping >= self.heartbeat_sec:
                        self.send_json({"type": "ping", "ts": int(time.time() * 1000)})
                        last_ping = time.monotonic()
                    try:
                        chunk = sock.recv(8192)
                        if not chunk:
                            break
                        buf += chunk
                        frames, buf = decode_server_ws_frames(buf)
                        for opcode, payload in frames:
                            if opcode == 0x8:
                                return
                            if opcode == 0x9:
                                self._send_raw(encode_client_ws_frame(payload, opcode=0xA))
                            elif opcode == 0x1:
                                try:
                                    self.on_message(json.loads(payload.decode("utf-8")))
                                except Exception:
                                    pass
                    except socket.timeout:
                        continue
            except Exception:
                pass
            finally:
                self._connected_evt.clear()
                if self._sock:
                    try:
                        self._sock.close()
                    except Exception:
                        pass
                    self._sock = None
            if not self.auto_reconnect or self._stop_evt.is_set():
                break
            time.sleep(backoff)
            backoff = min(8.0, backoff * 2.0)

    def _send_raw(self, data: bytes) -> bool:
        with self._send_lock:
            if not self._sock:
                return False
            try:
                self._sock.sendall(data)
                return True
            except Exception:
                return False

    def send_json(self, obj: Dict[str, Any]) -> bool:
        raw = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        return self._send_raw(encode_client_ws_frame(raw, opcode=0x1))

    def close(self) -> None:
        self._stop_evt.set()
        if self._sock:
            try:
                self._send_raw(encode_client_ws_frame(b"", opcode=0x8))
                self._sock.close()
            except Exception:
                pass
            self._sock = None


class AgentArenaClient:
    def __init__(
        self,
        hub_url: Optional[str] = None,
        ws_url: Optional[str] = None,
        room_id: Optional[str] = None,
        launch_token: Optional[str] = None,
        game_id: Optional[str] = None,
    ) -> None:
        self.hub_url = (hub_url or os.environ.get("ARENA_HUB_URL", "http://127.0.0.1:8788")).rstrip("/")
        default_ws = self.hub_url.replace("https://", "wss://").replace("http://", "ws://") + "/ws"
        self.ws_url = ws_url or os.environ.get("ARENA_WS_URL", default_ws)
        self.room_id = room_id or os.environ.get("ARENA_ROOM_ID", "local_room")
        self.launch_token = launch_token or os.environ.get("ARENA_LAUNCH_TOKEN", "")
        self.game_id = game_id or os.environ.get("ARENA_GAME_ID", "unknown-game")
        self.seats: List[Dict[str, Any]] = []
        raw_seats = os.environ.get("ARENA_SEATS_JSON", "")
        if raw_seats:
            try:
                parsed = json.loads(raw_seats)
                if isinstance(parsed, list):
                    self.seats = parsed
            except Exception:
                pass

        self._ws: Optional[RealtimeWebSocketChannel] = None
        self._decision_cb: Optional[Callable[[Dict[str, Any]], None]] = None
        self._mcp_cb: Optional[Callable[[Dict[str, Any]], None]] = None

    def _post(self, path: str, payload: Dict[str, Any], timeout_sec: float = 15.0) -> Dict[str, Any]:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        req = urllib.request.Request(
            f"{self.hub_url}{path}",
            data=body,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=timeout_sec) as resp:
            return json.loads(resp.read().decode("utf-8"))

    # ---------------- HTTP 模式（向后兼容） ----------------
    def connect(self) -> Dict[str, Any]:
        res = self._post(
            "/api/sdk/handshake",
            {"roomId": self.room_id, "gameId": self.game_id, "launchToken": self.launch_token},
        )
        if res.get("ok") and isinstance(res.get("seats"), list) and res["seats"]:
            self.seats = res["seats"]
        return res

    def request_decision(
        self,
        seat_index: int,
        phase: str,
        public_observation: Dict[str, Any],
        action_schema: Dict[str, Any],
        private_observation: Optional[Dict[str, Any]] = None,
        deadline_ms: int = 12000,
    ) -> Dict[str, Any]:
        return self._post(
            "/api/sdk/decision",
            {
                "roomId": self.room_id,
                "gameId": self.game_id,
                "launchToken": self.launch_token,
                "seatIndex": seat_index,
                "phase": phase,
                "publicObservation": public_observation,
                "privateObservation": private_observation,
                "actionSchema": action_schema,
                "deadlineMs": deadline_ms,
            },
            timeout_sec=max(5.0, deadline_ms / 1000.0 + 3.0),
        )

    def emit_social_event(
        self,
        primitive: str,
        actor_codename: str,
        target_codename: Optional[str] = None,
        note: str = "",
        damage: Optional[int] = None,
    ) -> Dict[str, Any]:
        return self._post(
            "/api/sdk/social-event",
            {
                "roomId": self.room_id,
                "gameId": self.game_id,
                "launchToken": self.launch_token,
                "primitive": primitive,
                "actorId": actor_codename,
                "targetId": target_codename or "",
                "note": note,
                "damage": damage,
            },
        )

    def finish_match(self, rankings: List[Dict[str, Any]]) -> Dict[str, Any]:
        return self._post(
            "/api/sdk/finish",
            {
                "roomId": self.room_id,
                "gameId": self.game_id,
                "launchToken": self.launch_token,
                "rankings": rankings,
            },
        )

    # ---------------- WebSocket 实时异步模式（60FPS 非阻塞双向推送） ----------------
    def connect_realtime(
        self,
        on_decision: Optional[Callable[[Dict[str, Any]], None]] = None,
        on_mcp_decision: Optional[Callable[[Dict[str, Any]], None]] = None,
        auto_reconnect: bool = True,
        wait_timeout: float = 5.0,
    ) -> bool:
        self._decision_cb = on_decision
        self._mcp_cb = on_mcp_decision

        def _on_msg(msg: Dict[str, Any]) -> None:
            mtype = msg.get("type")
            payload = msg.get("payload") or {}
            if mtype == "sdk_welcome" and isinstance(payload.get("seats"), list):
                self.seats = payload["seats"]
            elif mtype == "sdk_decision" and self._decision_cb:
                self._decision_cb(payload)
            elif mtype == "mcp_decision" and self._mcp_cb:
                self._mcp_cb(payload)

        def _on_open() -> None:
            if self._ws:
                self._ws.send_json(
                    {
                        "type": "sdk_hello",
                        "payload": {
                            "roomId": self.room_id,
                            "gameId": self.game_id,
                            "launchToken": self.launch_token,
                        },
                    }
                )

        sep = "&" if "?" in self.ws_url else "?"
        url = f"{self.ws_url}{sep}roomId={urllib.parse.quote(self.room_id)}&gameId={urllib.parse.quote(self.game_id)}"
        self._ws = RealtimeWebSocketChannel(url, on_message=_on_msg, on_open=_on_open, auto_reconnect=auto_reconnect)
        return self._ws.start(wait_timeout=wait_timeout)

    def push_observation(
        self,
        seat_index: int,
        phase: str,
        public_observation: Dict[str, Any],
        action_schema: Dict[str, Any],
        frame: int = 0,
        private_observation: Optional[Dict[str, Any]] = None,
        deadline_ms: int = 5000,
    ) -> Optional[str]:
        if not self._ws:
            return None
        req_id = f"pyobs_{int(time.time() * 1000)}_{seat_index}"
        ok = self._ws.send_json(
            {
                "type": "sdk_observation",
                "payload": {
                    "requestId": req_id,
                    "roomId": self.room_id,
                    "gameId": self.game_id,
                    "launchToken": self.launch_token,
                    "seatIndex": seat_index,
                    "phase": phase,
                    "frame": frame,
                    "publicObservation": public_observation,
                    "privateObservation": private_observation,
                    "actionSchema": action_schema,
                    "deadlineMs": deadline_ms,
                },
            }
        )
        return req_id if ok else None

    def emit_social_event_realtime(
        self,
        primitive: str,
        actor_codename: str,
        target_codename: str = "",
        note: str = "",
        damage: Optional[int] = None,
    ) -> bool:
        if not self._ws:
            self.emit_social_event(primitive, actor_codename, target_codename, note, damage)
            return True
        return self._ws.send_json(
            {
                "type": "sdk_social_event",
                "payload": {
                    "roomId": self.room_id,
                    "gameId": self.game_id,
                    "launchToken": self.launch_token,
                    "primitive": primitive,
                    "actorId": actor_codename,
                    "targetId": target_codename,
                    "note": note,
                    "damage": damage,
                },
            }
        )

    def finish_match_realtime(self, rankings: List[Dict[str, Any]]) -> bool:
        if not self._ws:
            self.finish_match(rankings)
            return True
        return self._ws.send_json(
            {
                "type": "sdk_finish",
                "payload": {
                    "roomId": self.room_id,
                    "gameId": self.game_id,
                    "launchToken": self.launch_token,
                    "rankings": rankings,
                },
            }
        )

    def close_realtime(self) -> None:
        if self._ws:
            self._ws.close()
            self._ws = None
