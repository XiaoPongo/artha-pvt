p='scripts/run-benchmark.mts'
s=open(p).read()
a='''import { mkdirSync, writeFileSync, appendFileSync, existsSync, statSync, readdirSync, readFileSync } from "node:fs";'''
b='''import { mkdirSync, writeFileSync, appendFileSync, existsSync, statSync, readdirSync, readFileSync, rmSync } from "node:fs";'''
assert a in s; s=s.replace(a,b)
a='''  if (first === null) first = null;
'''
assert a in s; s=s.replace(a,'')
a=''' *   npx tsx scripts/run-benchmark.ts --rules
 *   npx tsx scripts/run-benchmark.ts --model=smol
 *   npx tsx scripts/run-benchmark.ts --model=qwen --dtype=q4f16 --threads=2
 */'''
b=''' *   npx tsx scripts/run-benchmark.mts --rules
 *   npx tsx scripts/run-benchmark.mts --model=smol
 *   npx tsx scripts/run-benchmark.mts --model=qwen --dtype=q4f16 --threads=2
 *   npx tsx scripts/run-benchmark.mts --model=gemma --stride=3 --resume
 *
 * `--resume` continues an interrupted run from the per-row progress file.
 */'''
assert a in s; s=s.replace(a,b)
a='''  console.error("Usage: --model=qwen|smol|gemma [--dtype=q4f16] [--threads=2] [--limit=N] [--stride=N] [--maxNew=110] | --rules");'''
b='''  console.error("Usage: --model=qwen|smol|gemma [--dtype=q4f16] [--threads=2] [--limit=N] [--stride=N] [--maxNew=110] [--resume] | --rules");'''
assert a in s; s=s.replace(a,b)
open(p,'w').write(s)

p='scripts/run-all-benchmarks.sh'
s=open(p).read()
a='''run --model=smol  > benchmark-results/raw/run-smol.log 2>&1
run --model=qwen --stride=2 > benchmark-results/raw/run-qwen.log 2>&1
run --model=gemma --stride=3 > benchmark-results/raw/run-gemma.log 2>&1'''
b='''# Every run resumes if its progress file exists, so the script can simply be
# started again after an interruption.
run --model=smol --resume > benchmark-results/raw/run-smol.log 2>&1
run --model=qwen --stride=2 --resume > benchmark-results/raw/run-qwen.log 2>&1
run --model=gemma --stride=3 --resume > benchmark-results/raw/run-gemma.log 2>&1'''
assert a in s; s=s.replace(a,b)
open(p,'w').write(s)
print("ok")
