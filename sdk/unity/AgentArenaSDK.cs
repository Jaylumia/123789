using System;
using System.Collections;
using System.Collections.Concurrent;
using System.Net.WebSockets;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using UnityEngine;
using UnityEngine.Networking;

namespace AgentArena.SDK
{
    /// <summary>
    /// Agent Arena 官方 Unity C# 开放游戏 SDK v2.0（零第三方插件依赖）
    /// 同时支持：
    ///   1) HTTP 协程接口（适合 TURN_BASED 回合制游戏）
    ///   2) 原生 ClientWebSocket 双向实时异步通道（适合 60FPS 实时动作/3D 游戏，自动切回 Unity 主线程派发事件）
    /// </summary>
    public class AgentArenaSDK : MonoBehaviour
    {
        public string HubUrl { get; private set; }
        public string WsUrl { get; private set; }
        public string RoomId { get; private set; }
        public string GameId { get; private set; }
        public string LaunchToken { get; private set; }
        public string RawSeatsJson { get; private set; }
        public bool IsRealtimeConnected => _ws != null && _ws.State == WebSocketState.Open;

        /// <summary>主线程安全回调：收到平台动态 Action Schema 异步决策 JSON 时触发</summary>
        public event Action<string> OnRealtimeDecision;
        /// <summary>主线程安全回调：收到外部 MCP Agent 接管决策 JSON 时触发</summary>
        public event Action<string> OnMcpDecision;
        /// <summary>主线程安全回调：收到 sdk_welcome 握手欢迎包（含座位与角色 DNA）时触发</summary>
        public event Action<string> OnRealtimeWelcome;

        private ClientWebSocket _ws;
        private CancellationTokenSource _wsCts;
        private readonly ConcurrentQueue<string> _incomingQueue = new ConcurrentQueue<string>();

        void Awake()
        {
            HubUrl = (Environment.GetEnvironmentVariable("ARENA_HUB_URL") ?? "http://127.0.0.1:8788").TrimEnd('/');
            string defaultWs = HubUrl.Replace("https://", "wss://").Replace("http://", "ws://") + "/ws";
            WsUrl = Environment.GetEnvironmentVariable("ARENA_WS_URL") ?? defaultWs;
            RoomId = Environment.GetEnvironmentVariable("ARENA_ROOM_ID") ?? "local_room";
            GameId = Environment.GetEnvironmentVariable("ARENA_GAME_ID") ?? "unity-custom-game";
            LaunchToken = Environment.GetEnvironmentVariable("ARENA_LAUNCH_TOKEN") ?? "";
            RawSeatsJson = Environment.GetEnvironmentVariable("ARENA_SEATS_JSON") ?? "[]";
        }

        void Update()
        {
            // 在 Unity 主线程安全派发后台 WebSocket 接收到的全部决策消息
            while (_incomingQueue.TryDequeue(out string rawJson))
            {
                if (rawJson.Contains("\"type\":\"sdk_decision\""))
                    OnRealtimeDecision?.Invoke(rawJson);
                else if (rawJson.Contains("\"type\":\"mcp_decision\""))
                    OnMcpDecision?.Invoke(rawJson);
                else if (rawJson.Contains("\"type\":\"sdk_welcome\""))
                    OnRealtimeWelcome?.Invoke(rawJson);
            }
        }

        void OnDestroy()
        {
            CloseRealtime();
        }

        // ---------------- WebSocket 实时异步通信 (REALTIME_ASYNC) ----------------

        public async Task ConnectRealtimeAsync(bool autoReconnect = true)
        {
            CloseRealtime();
            _wsCts = new CancellationTokenSource();
            var ct = _wsCts.Token;

            _ = Task.Run(async () =>
            {
                int retryMs = 500;
                while (!ct.IsCancellationRequested)
                {
                    try
                    {
                        _ws = new ClientWebSocket();
                        string sep = WsUrl.Contains("?") ? "&" : "?";
                        var uri = new Uri($"{WsUrl}{sep}roomId={Uri.EscapeDataString(RoomId)}&gameId={Uri.EscapeDataString(GameId)}");
                        await _ws.ConnectAsync(uri, ct);
                        retryMs = 500;

                        string hello = "{"
                            + "\"type\":\"sdk_hello\",\"payload\":{"
                            + $"\"roomId\":\"{Esc(RoomId)}\","
                            + $"\"gameId\":\"{Esc(GameId)}\","
                            + $"\"launchToken\":\"{Esc(LaunchToken)}\""
                            + "}}";
                        await SendWsTextAsync(hello, ct);

                        var buffer = new byte[16384];
                        var sb = new StringBuilder();
                        while (_ws.State == WebSocketState.Open && !ct.IsCancellationRequested)
                        {
                            var res = await _ws.ReceiveAsync(new ArraySegment<byte>(buffer), ct);
                            if (res.MessageType == WebSocketMessageType.Close) break;
                            sb.Append(Encoding.UTF8.GetString(buffer, 0, res.Count));
                            if (res.EndOfMessage)
                            {
                                _incomingQueue.Enqueue(sb.ToString());
                                sb.Clear();
                            }
                        }
                    }
                    catch (Exception ex)
                    {
                        if (!ct.IsCancellationRequested)
                            Debug.LogWarning($"[AgentArenaSDK] WS disconnected: {ex.Message}");
                    }

                    if (!autoReconnect || ct.IsCancellationRequested) break;
                    try { await Task.Delay(retryMs, ct); } catch { break; }
                    retryMs = Math.Min(8000, retryMs * 2);
                }
            }, ct);
        }

        public async Task PushObservationAsync(
            int seatIndex,
            string phase,
            int frame,
            string publicObsJson,
            string privateObsJson,
            string actionSchemaJson,
            int deadlineMs = 5000)
        {
            if (!IsRealtimeConnected) return;
            string priv = string.IsNullOrEmpty(privateObsJson) ? "null" : privateObsJson;
            string reqId = $"uobs_{DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}_{seatIndex}";
            string msg = "{"
                + "\"type\":\"sdk_observation\",\"payload\":{"
                + $"\"requestId\":\"{reqId}\","
                + $"\"roomId\":\"{Esc(RoomId)}\","
                + $"\"gameId\":\"{Esc(GameId)}\","
                + $"\"launchToken\":\"{Esc(LaunchToken)}\","
                + $"\"seatIndex\":{seatIndex},"
                + $"\"phase\":\"{Esc(phase)}\","
                + $"\"frame\":{frame},"
                + $"\"publicObservation\":{publicObsJson},"
                + $"\"privateObservation\":{priv},"
                + $"\"actionSchema\":{actionSchemaJson},"
                + $"\"deadlineMs\":{deadlineMs}"
                + "}}";
            await SendWsTextAsync(msg, _wsCts?.Token ?? CancellationToken.None);
        }

        public async Task EmitSocialEventRealtimeAsync(string primitive, string actorCodename, string targetCodename, string note = "")
        {
            if (!IsRealtimeConnected) return;
            string msg = "{"
                + "\"type\":\"sdk_social_event\",\"payload\":{"
                + $"\"roomId\":\"{Esc(RoomId)}\","
                + $"\"gameId\":\"{Esc(GameId)}\","
                + $"\"launchToken\":\"{Esc(LaunchToken)}\","
                + $"\"primitive\":\"{Esc(primitive)}\","
                + $"\"actorId\":\"{Esc(actorCodename)}\","
                + $"\"targetId\":\"{Esc(targetCodename)}\","
                + $"\"note\":\"{Esc(note)}\""
                + "}}";
            await SendWsTextAsync(msg, _wsCts?.Token ?? CancellationToken.None);
        }

        public void CloseRealtime()
        {
            try { _wsCts?.Cancel(); } catch { }
            try { _ws?.Dispose(); } catch { }
            _ws = null;
        }

        private async Task SendWsTextAsync(string text, CancellationToken ct)
        {
            if (_ws == null || _ws.State != WebSocketState.Open) return;
            byte[] bytes = Encoding.UTF8.GetBytes(text);
            await _ws.SendAsync(new ArraySegment<byte>(bytes), WebSocketMessageType.Text, true, ct);
        }

        // ---------------- HTTP 协程接口（向后兼容 TURN_BASED） ----------------

        public IEnumerator Connect(Action<string> onSuccess, Action<string> onError = null)
        {
            string body = $"{{\"roomId\":\"{Esc(RoomId)}\",\"gameId\":\"{Esc(GameId)}\",\"launchToken\":\"{Esc(LaunchToken)}\"}}";
            yield return PostJson("/api/sdk/handshake", body, onSuccess, onError);
        }

        public IEnumerator RequestDecision(
            int seatIndex,
            string phase,
            string publicObsJson,
            string privateObsJson,
            string actionSchemaJson,
            Action<string> onDecisionJson,
            Action<string> onError = null)
        {
            string priv = string.IsNullOrEmpty(privateObsJson) ? "null" : privateObsJson;
            string body = "{"
                + $"\"roomId\":\"{Esc(RoomId)}\","
                + $"\"gameId\":\"{Esc(GameId)}\","
                + $"\"launchToken\":\"{Esc(LaunchToken)}\","
                + $"\"seatIndex\":{seatIndex},"
                + $"\"phase\":\"{Esc(phase)}\","
                + $"\"publicObservation\":{publicObsJson},"
                + $"\"privateObservation\":{priv},"
                + $"\"actionSchema\":{actionSchemaJson}"
                + "}";
            yield return PostJson("/api/sdk/decision", body, onDecisionJson, onError);
        }

        public IEnumerator EmitSocialEvent(string primitive, string actorCodename, string targetCodename, string note = "")
        {
            string body = "{"
                + $"\"roomId\":\"{Esc(RoomId)}\","
                + $"\"gameId\":\"{Esc(GameId)}\","
                + $"\"launchToken\":\"{Esc(LaunchToken)}\","
                + $"\"primitive\":\"{Esc(primitive)}\","
                + $"\"actorId\":\"{Esc(actorCodename)}\","
                + $"\"targetId\":\"{Esc(targetCodename)}\","
                + $"\"note\":\"{Esc(note)}\""
                + "}";
            yield return PostJson("/api/sdk/social-event", body, null, null);
        }

        public IEnumerator FinishMatch(string rankingsArrayJson, Action<string> onComplete = null)
        {
            string body = "{"
                + $"\"roomId\":\"{Esc(RoomId)}\","
                + $"\"gameId\":\"{Esc(GameId)}\","
                + $"\"launchToken\":\"{Esc(LaunchToken)}\","
                + $"\"rankings\":{rankingsArrayJson}"
                + "}";
            yield return PostJson("/api/sdk/finish", body, onComplete, null);
        }

        private IEnumerator PostJson(string path, string jsonBody, Action<string> onSuccess, Action<string> onError)
        {
            using (var req = new UnityWebRequest(HubUrl + path, "POST"))
            {
                byte[] bytes = Encoding.UTF8.GetBytes(jsonBody);
                req.uploadHandler = new UploadHandlerRaw(bytes);
                req.downloadHandler = new DownloadHandlerBuffer();
                req.SetRequestHeader("Content-Type", "application/json");
                req.timeout = 15;
                yield return req.SendWebRequest();

                if (req.result == UnityWebRequest.Result.Success)
                    onSuccess?.Invoke(req.downloadHandler.text);
                else
                    onError?.Invoke(req.error + " " + req.downloadHandler.text);
            }
        }

        private static string Esc(string s)
        {
            return (s ?? "").Replace("\\", "\\\\").Replace("\"", "\\\"");
        }
    }
}
