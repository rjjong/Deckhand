# Judge regression suite

Each line contains the expected Comprehensive Rules numbers, a yes/no key and an original scenario. The key assumes ordinary Magic rules and no unstated effects. The cases were authored against the [Wizards rules](https://magic.wizards.com/en/rules) effective November 6, 2026. A second human reviewer has not signed off on these answers.

Download the TXT file from Wizards and the JSON rules from https://api.academyruins.com/cr to separate local files. Run with Node 24.

    node scripts/benchmark-judge.mjs academy.json Wizards.txt

This checks each cited passage for agreement between the two files before scoring retrieval. It does not infer a verdict from the passage. Review changed rules and affected keys before updating the fixtures. The 100 scenarios are a development set used for tuning, so scores are not an independent accuracy estimate.

Add `--answers` with OLLAMA_URL set to a local Ollama instance for sequential inference. This consumes GPU time. It compares the first yes/no word and reports confident misses. Inspect the emitted reasoning and citations separately. Questions and keys are never included together in the model prompt.
