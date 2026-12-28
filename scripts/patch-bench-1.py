p='scripts/run-benchmark.mts'
s=open(p).read()
a='''async function generate(messages: unknown[]): Promise<Generation> {'''
b='''function renderPrompt(messages: unknown[]): string {
  // transformers.js v4 does not template a message array passed to the
  // generator, so the chat template is applied explicitly.
  const extra: Record<string, unknown> = model.noThink ? { enable_thinking: false } : {};
  return tokenizer.apply_chat_template(messages, { tokenize: false, add_generation_prompt: true, ...extra }) as string;
}

async function generate(messages: unknown[]): Promise<Generation> {
  const prompt = renderPrompt(messages);'''
assert a in s; s=s.replace(a,b,1)
a='''    out = await generator(messages, { max_new_tokens: maxNew, do_sample: false, temperature: 1.0, return_full_text: false, streamer });
  } catch (err) {
    // Older runtimes may not accept a streamer; fall back to a plain call.
    out = await generator(messages, { max_new_tokens: maxNew, do_sample: false, temperature: 1.0, return_full_text: false });
  }'''
b='''    out = await generator(prompt, { max_new_tokens: maxNew, do_sample: false, temperature: 1.0, return_full_text: false, streamer });
  } catch (err) {
    // Older runtimes may not accept a streamer; fall back to a plain call.
    out = await generator(prompt, { max_new_tokens: maxNew, do_sample: false, temperature: 1.0, return_full_text: false });
  }
  if (first === null) first = null;'''
assert a in s; s=s.replace(a,b,1)
a='''  runtime: `@huggingface/transformers ${require("@huggingface/transformers/package.json").version}`,'''
b='''  runtime: `@huggingface/transformers ${JSON.parse(readFileSync(join(here, "..", "node_modules", "@huggingface", "transformers", "package.json"), "utf8")).version}`,'''
assert a in s; s=s.replace(a,b,1)
a='''import { mkdirSync, writeFileSync, appendFileSync, existsSync, statSync, readdirSync } from "node:fs";'''
b='''import { mkdirSync, writeFileSync, appendFileSync, existsSync, statSync, readdirSync, readFileSync } from "node:fs";'''
assert a in s; s=s.replace(a,b,1)
a='''const require = createRequire(import.meta.url);
'''
assert a in s; s=s.replace(a,'',1)
s=s.replace('import { createRequire } from "node:module";\n','',1)
open(p,'w').write(s)

p='src/lib/ai/extraction/llm.ts'
s=open(p).read()
a='''  const result = llmExtractionSchema.safeParse(raw);
  if (!result.success) return null;
  return result.data;'''
b='''  const result = llmExtractionSchema.safeParse(raw);
  if (!result.success) return null;
  // Every key is optional, so an echoed prompt fragment would otherwise pass
  // validation. A usable reply names at least a type or an amount.
  if (result.data.type === undefined || result.data.type === null) {
    if (result.data.amount === undefined || result.data.amount === null || result.data.amount === "") return null;
  }
  return result.data;'''
assert a in s; s=s.replace(a,b,1)
open(p,'w').write(s)
print("ok")
