p='scripts/run-benchmark.mts'
s=open(p).read()
a='''  const visible = typeof text === "string" ? text : JSON.stringify(text);
  const tokens = count > 0 ? count : Number(tokenizer(visible.replace(/<think>[\\s\\S]*?<\\/think>/gi, "")).input_ids.dims[0] ?? 0);'''
b='''  const visible = typeof text === "string" ? text : JSON.stringify(text);
  // The streamer callback fires per decoded chunk, not per token, so the
  // output is re-tokenized for an exact generated-token count.
  const visibleTokens = Number(tokenizer(visible.replace(/<think>[\\s\\S]*?<\\/think>/gi, "")).input_ids.dims[0] ?? 0);
  const tokens = Math.max(count, visibleTokens);'''
assert a in s, "tokens"; s=s.replace(a,b,1)
open(p,'w').write(s)
print("ok")
