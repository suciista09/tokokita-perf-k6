# Rebuild data/messages.json from the bot repo's golden set.
# Usage: python3 data/make_message.py ../ai-support-bot-evals/evals/data/golden.jsonl
import json, sys
rows = [json.loads(l) for l in open(sys.argv[1], encoding="utf-8") if l.strip()]
out = []
for r in rows:
    lang = r["language"][0] if isinstance(r["language"], list) else r["language"]
    out.append({"id": r["id"], "lang": lang, "message": r["message"], "needs_human": r["needs_human"]})
with open("data/messages.json", "w", encoding="utf-8") as f:
    f.write("[\n" + ",\n".join("  " + json.dumps(o, ensure_ascii=False) for o in out) + "\n]\n")
print(f"Wrote data/messages.json ({len(out)} messages)")
