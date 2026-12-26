#!/usr/bin/env python3
"""
《赛博吹牛骰子 (Cyber Liar's Dice)》— Agent Arena 外部独立进程开放游戏样板
演示外部游戏如何：
  1. 被桌面启动器以独立进程拉起，通过环境变量握手本地守护进程（不接触任何 API Key）
  2. 为每个座位分发私密手牌（5 颗暗骰，严格视野隔离）
  3. 动态把本游戏的 Action Schema 发给平台，驱动不同大模型/性格做心理博弈
  4. 把“当场拆穿 / 嘲讽 / 重创”翻译为通用社交原语回写跨局记忆，并在赛后结算 Elo 天梯！
"""
from __future__ import annotations

import json
import os
import random
import sys
import time
from pathlib import Path

# 引入官方 Python SDK
SDK_DIR = Path(__file__).resolve().parents[2] / "sdk" / "python"
sys.path.insert(0, str(SDK_DIR))
from agent_arena_sdk import AgentArenaClient  # noqa: E402

MANIFEST_PATH = Path(__file__).resolve().parent / "arena-game.manifest.json"
MANIFEST = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
ACTION_SCHEMA = MANIFEST["actionSchemas"]["BID_OR_CHALLENGE"]


def log(msg: str) -> None:
    print(msg, flush=True)


def run_match() -> None:
    client = AgentArenaClient(game_id=MANIFEST["gameId"])
    log(f"🎲 [Cyber Dice Duel] 启动外部进程，连接本地守护进程 {client.hub_url} (房间: {client.room_id})")

    try:
        hs = client.connect()
        log(f"✅ 握手成功！拿到 {len(client.seats)} 个平台角色槽位。")
    except Exception as exc:
        log(f"⚠ 握手异常（退回本地演练座位）：{exc}")

    default_names = ["星轨", "阿火", "苏白", "林岚"]
    players = []
    for i in range(4):
        seat = client.seats[i] if i < len(client.seats) else {}
        ch = seat.get("character") or {}
        players.append(
            {
                "seatIndex": i,
                "codename": ch.get("codename") or default_names[i],
                "mbti": ch.get("mbti") or "ENTP",
                "diceCount": 3,
                "dice": [],
            }
        )

    max_rounds = int(os.environ.get("DICE_ROUNDS", "4"))
    for rnd in range(1, max_rounds + 1):
        alive = [p for p in players if p["diceCount"] > 0]
        if len(alive) <= 1:
            break

        for p in alive:
            p["dice"] = [random.randint(1, 6) for _ in range(p["diceCount"])]

        total_dice = sum(p["diceCount"] for p in alive)
        current_bid = {"count": 2, "face": 2, "bidder": None}
        log(f"\n====== 第 {rnd} 轮暗骰开局（全场共 {total_dice} 颗骰子）======")

        turn_idx = (rnd - 1) % len(alive)
        for step in range(8):
            actor = alive[turn_idx % len(alive)]
            prev_bidder = current_bid["bidder"]
            pub_obs = {
                "round": rnd,
                "totalDiceOnTable": total_dice,
                "currentBid": {
                    "count": current_bid["count"],
                    "face": current_bid["face"],
                    "bidder": prev_bidder["codename"] if prev_bidder else "无(你是首个叫点)",
                },
                "alivePlayers": [{"name": x["codename"], "diceLeft": x["diceCount"]} for x in alive],
            }
            priv_obs = {
                "myHiddenDice": actor["dice"],
                "note": "这是只有你自己能看到的暗骰，切勿直接泄露全部真实点数！",
            }

            try:
                res = client.request_decision(
                    seat_index=actor["seatIndex"],
                    phase="BID_OR_CHALLENGE",
                    public_observation=pub_obs,
                    private_observation=priv_obs,
                    action_schema=ACTION_SCHEMA,
                )
                act = res.get("action") or {}
                move = act.get("move", "RAISE_BID")
                thought = res.get("thought", "")
                utterance = res.get("utterance") if res.get("speak") else None
            except Exception:
                move = "CHALLENGE_LIAR" if (prev_bidder and current_bid["count"] >= max(3, total_dice // 2)) else "RAISE_BID"
                act = {"move": move, "claimCount": current_bid["count"] + 1, "claimFace": random.randint(2, 6)}
                thought = "本地回退决策"
                utterance = None

            if utterance:
                log(f"  🎙 {actor['codename']}({actor['mbti']})：「{utterance}」  [💭 {thought}]")
            else:
                log(f"  🤫 {actor['codename']}({actor['mbti']}) 沉默行动 [💭 {thought}]")

            if move == "CHALLENGE_LIAR" and prev_bidder is not None:
                actual_cnt = sum(p["dice"].count(current_bid["face"]) for p in alive)
                log(
                    f"  💥 {actor['codename']} 当场开盒质疑 {prev_bidder['codename']}！"
                    f"宣称 {current_bid['count']} 个 {current_bid['face']}，全场实际共有 {actual_cnt} 个！"
                )
                if actual_cnt >= current_bid["count"]:
                    actor["diceCount"] = max(0, actor["diceCount"] - 1)
                    log(f"  ❌ 质疑失败！{actor['codename']} 扣 1 颗骰子（剩余 {actor['diceCount']}）")
                    client.emit_social_event("HURT", prev_bidder["codename"], actor["codename"], "吹牛反杀质疑者")
                else:
                    prev_bidder["diceCount"] = max(0, prev_bidder["diceCount"] - 1)
                    log(f"  ✅ 拆穿成功！{prev_bidder['codename']} 吹牛被抓，扣 1 颗骰子（剩余 {prev_bidder['diceCount']}）")
                    client.emit_social_event("BETRAYED", actor["codename"], prev_bidder["codename"], "当众拆穿吹牛扣骰")
                break

            new_cnt = max(current_bid["count"] + 1, int(act.get("claimCount", current_bid["count"] + 1)))
            new_face = max(1, min(6, int(act.get("claimFace", random.randint(2, 6)))))
            current_bid = {"count": min(total_dice, new_cnt), "face": new_face, "bidder": actor}
            log(f"  ⚡ {actor['codename']} 叫点：全场至少 {current_bid['count']} 颗 [{current_bid['face']}点]")
            if move == "BLUFF_TAUNT" and prev_bidder is not None:
                client.emit_social_event("TAUNTED", actor["codename"], prev_bidder["codename"], "加码吹牛贴脸挑衅")

            turn_idx += 1
            time.sleep(0.25)

    rankings = sorted(players, key=lambda x: x["diceCount"], reverse=True)
    log("\n🏆 终局排名：")
    rank_payload = []
    for idx, p in enumerate(rankings, start=1):
        log(f"  #{idx} {p['codename']} (剩余 {p['diceCount']} 颗骰子)")
        rank_payload.append({"rank": idx, "codename": p["codename"], "score": p["diceCount"]})

    try:
        fin = client.finish_match(rank_payload)
        log(f"📊 已回传平台结算 Elo 并提炼赛后语义记忆：{fin}")
    except Exception as exc:
        log(f"⚠ 结算上报失败：{exc}")


if __name__ == "__main__":
    run_match()
