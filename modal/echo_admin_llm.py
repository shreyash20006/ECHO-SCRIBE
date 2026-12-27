"""
ECHO SCRIBE — Self-Hosted Private Admin AI Copilot (Modal.com Serverless GPU)

- Runs Qwen2.5-7B-Instruct (sharp Hinglish + English + numbers) on an L4 GPU.
- Uses a persistent Modal Volume to cache weights (fast repeat cold starts).
- Scales to ZERO after 2 minutes idle (cost = $0 when not chatting).
- Protected by Bearer token via Modal Secret `echo-admin-llm-secret`.

Deploy from Google Colab or any Python 3.10+ terminal:
  pip install modal
  modal setup
  modal secret create echo-admin-llm-secret ECHO_LLM_API_KEY=<your-random-secret>
  modal deploy modal/echo_admin_llm.py
"""

from __future__ import annotations

import hmac
import os
from typing import Any

import modal

MODEL_ID = os.environ.get("ECHO_LLM_MODEL_ID", "Qwen/Qwen2.5-7B-Instruct")
CACHE_DIR = "/models"

app = modal.App("echo-scribe-admin-llm")
model_volume = modal.Volume.from_name("echo-scribe-llm-cache", create_if_missing=True)

image = (
    modal.Image.debian_slim(python_version="3.11")
    .pip_install(
        "torch>=2.4.0",
        "transformers>=4.46.0",
        "accelerate>=1.0.0",
        "fastapi[standard]>=0.115.0",
        "pydantic>=2.9.0",
    )
    .env({"HF_HOME": CACHE_DIR, "TOKENIZERS_PARALLELISM": "false"})
)


@app.cls(
    image=image,
    gpu="L4",
    timeout=300,
    scaledown_window=120,
    volumes={CACHE_DIR: model_volume},
    secrets=[modal.Secret.from_name("echo-admin-llm-secret")],
)
class EchoAdminLLM:
    @modal.enter()
    def load_model(self) -> None:
        import torch
        from transformers import AutoModelForCausalLM, AutoTokenizer

        self.tokenizer = AutoTokenizer.from_pretrained(MODEL_ID, cache_dir=CACHE_DIR)
        self.model = AutoModelForCausalLM.from_pretrained(
            MODEL_ID,
            torch_dtype=torch.bfloat16,
            device_map="auto",
            cache_dir=CACHE_DIR,
        )
        self.model.eval()
        # Persist downloaded weights once
        model_volume.commit()

    def _generate(self, messages: list[dict[str, str]], max_tokens: int, temperature: float) -> str:
        import torch

        prompt = self.tokenizer.apply_chat_template(
            messages,
            tokenize=False,
            add_generation_prompt=True,
        )
        inputs = self.tokenizer([prompt], return_tensors="pt").to(self.model.device)
        safe_max = max(64, min(int(max_tokens or 600), 1024))
        safe_temp = max(0.05, min(float(temperature or 0.3), 1.2))

        with torch.no_grad():
            outputs = self.model.generate(
                **inputs,
                max_new_tokens=safe_max,
                do_sample=True,
                temperature=safe_temp,
                top_p=0.9,
                pad_token_id=self.tokenizer.eos_token_id,
            )

        generated = outputs[0][inputs["input_ids"].shape[1]:]
        return self.tokenizer.decode(generated, skip_special_tokens=True).strip()

    @modal.fastapi_endpoint(method="POST")
    def chat(self, payload: dict[str, Any], authorization: str = "") -> dict[str, Any]:
        expected = os.environ.get("ECHO_LLM_API_KEY", "").strip()
        provided = ""
        if authorization.lower().startswith("bearer "):
            provided = authorization[7:].strip()

        if not expected or not provided or not hmac.compare_digest(expected, provided):
            from fastapi import HTTPException

            raise HTTPException(status_code=401, detail="Unauthorized")

        raw_messages = payload.get("messages")
        if not isinstance(raw_messages, list) or not raw_messages:
            from fastapi import HTTPException

            raise HTTPException(status_code=400, detail="messages array is required")

        messages = [
            {
                "role": "system" if m.get("role") == "system" else ("assistant" if m.get("role") == "assistant" else "user"),
                "content": str(m.get("content", ""))[:12000],
            }
            for m in raw_messages[-10:]
        ]
        reply = self._generate(
            messages=messages,
            max_tokens=int(payload.get("max_tokens", 650)),
            temperature=float(payload.get("temperature", 0.3)),
        )
        return {
            "model": MODEL_ID,
            "choices": [
                {
                    "index": 0,
                    "message": {"role": "assistant", "content": reply},
                    "finish_reason": "stop",
                }
            ],
        }
