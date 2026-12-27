# Deploy Private ECHO SCRIBE Admin AI on Modal.com (Google Colab — 5 Min)

Because Python is not required locally, you can deploy `modal/echo_admin_llm.py` from a free **Google Colab** notebook directly into your Modal workspace (`sb108750`).

- **GPU:** `L4` (24 GB VRAM) — **scales to zero after 2 minutes idle (`$0` when idle!)**
- **Model:** `Qwen/Qwen2.5-7B-Instruct` (strong Hinglish + English + numbers)
- **Credits:** Uses your Modal Starter **`$30/month` free compute credits**

---

## Step 1: Open Google Colab → Run Cell 1
Go to https://colab.research.google.com/ → **New Notebook** → paste and run:

```python
!pip install -q modal
!modal setup
```
*(Approve the browser sign-in link using your `sb108750` Modal account.)*

---

## Step 2: Create Your Secret Token → Run Cell 2
```python
import secrets
api_key = "echo_modal_" + secrets.token_hex(24)
print("SAVE THIS SECRET (paste into Supabase as MODAL_LLM_API_KEY):")
print(api_key)
!modal secret create echo-admin-llm-secret ECHO_LLM_API_KEY={api_key}
```
*(Never paste this token in chat!)*

---

## Step 3: Deploy the App → Run Cell 3
Upload `modal/echo_admin_llm.py` from this repo into Colab (left sidebar → Files icon → Upload), then run:

```python
!modal deploy echo_admin_llm.py
```

Modal will print a live HTTPS endpoint URL like:
`https://sb108750--echo-scribe-admin-llm-echoadminllm-chat.modal.run`

---

## Step 4: Connect to Supabase (Edge Functions → Secrets)
Open `https://supabase.com/dashboard/project/wabtndxxhjhxarvvisyz/functions/secrets` and add:

| Secret Name | Value |
| :--- | :--- |
| `MODAL_LLM_URL` | `https://sb108750--echo-scribe-admin-llm-echoadminllm-chat.modal.run` |
| `MODAL_LLM_API_KEY` | the `echo_modal_...` token from Step 2 |

That's it! Click **`Ask AI`** in your ECHO SCRIBE Admin Portal — `admin-ai-assistant` automatically prefers your private Modal GPU server, and falls back to `GEMINI_API_KEY` / `GROQ_API_KEY` if configured.
