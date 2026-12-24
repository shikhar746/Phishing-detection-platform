# ml: the scam-detection model

Fine-tunes `Qwen3.5-0.8B` to answer `{"isScam": true, "scamType": "job"}` for a message. This is Phase 3 of [plan.md](../plan.md).

| File | Purpose |
|---|---|
| `prepare.ts` | Builds the training files: `npm run ml:data` |
| `prompt.txt` | The prompt, for training and for the model app. Changing it means training again |
| `extra.csv` | 56 examples for scams the public sets lack: UPI, and people posing as a boss or relative. Synthetic, written by Claude |
| `finetune.ipynb` | Trains and compares the model in Google Colab |
| `data/` | Downloads and training files (not in git) |

## Train

1. Download the CSV from the [Mendeley SMS Phishing dataset](https://data.mendeley.com/datasets/f45bkkt8pr/1) in your browser and save it as `ml/data/mendeley.csv`. The script can't fetch it, because the site blocks automated downloads. The other dataset is fetched for you.
2. Put your real test messages in `evals/messages.csv` if you have them. Training works without them; the final comparison doesn't.
3. Run `npm run ml:data`.
4. Open `finetune.ipynb` in [Google Colab](https://colab.research.google.com) (File → Upload notebook), choose a T4 GPU, then Runtime → Run all. Upload the files from `ml/data/` when it asks.
5. Keep the `adapter.zip` it downloads. It is the trained model and its results.

`test.jsonl` is made from your private messages. Phone numbers, codes, emails and account numbers are hidden before you upload it, but **names and addresses are not**, so remove those from `evals/messages.csv` yourself.

## What the script does

- Hides private details with the API's own `mask.ts`, so the model trains on what it will see in use.
- Leaves out anything close to a test message, then near-duplicates, and only then splits off 10% for validation.
- Leaves out the Mendeley set's `spam`, because adverts aren't scams. Its scam types are guessed from the wording.

## Data and licences

| Source | Licence | Notes |
|---|---|---|
| [Mendeley SMS Phishing](https://data.mendeley.com/datasets/f45bkkt8pr/1), S. Mishra and D. Soni | CC BY 4.0: credit the authors | Real messages, English |
| [Indian Scam SMS](https://huggingface.co/datasets/Ridham115/indian-scam-sms-synthetic-audited), Ridham115 | CC BY 4.0: credit the author | Synthetic. Part was written by Gemini, whose terms may limit using it to build competing models |
| [Qwen3.5](https://huggingface.co/Qwen/Qwen3.5-0.8B) | Apache 2.0 | |
