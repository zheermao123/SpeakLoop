import ctypes
import io
import os
import threading
import time

import numpy as np
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

try:
    import torch
except ImportError:  # the ocr role runs in a torch-free environment
    torch = None

ROLE = os.environ.get("AI_ROLE", "")
if ROLE not in ("asr", "tts", "ocr"):
    raise SystemExit("env AI_ROLE must be 'asr', 'tts' or 'ocr'")

MODELS_DIR = os.path.join(os.path.dirname(__file__), "models")
ASR_NAME = os.environ.get("ASR_MODEL", "Qwen3-ASR-0.6B")
ASR_NAME = ASR_NAME.split("/")[-1]  # accept repo-id form, use local dirname
TTS_NAME = os.environ.get("TTS_MODEL", "Qwen3-TTS-12Hz-1.7B-CustomVoice")

app = FastAPI(title=f"speakloop-{ROLE}-server")
_loaded: dict = {"asr": None, "tts": None, "ocr": None}
_model_lock = threading.RLock()


def get_asr():
    if _loaded["asr"] is None:
        with _model_lock:
            if _loaded["asr"] is None:
                from qwen_asr import Qwen3ASRModel

                _loaded["asr"] = Qwen3ASRModel.from_pretrained(
                    os.path.join(MODELS_DIR, ASR_NAME),
                    dtype=torch.bfloat16,
                    device_map="cuda:0",
                    attn_implementation="sdpa",
                    max_new_tokens=512,
                )
    return _loaded["asr"]


def get_tts():
    if _loaded["tts"] is None:
        with _model_lock:
            if _loaded["tts"] is None:
                from qwen_tts import Qwen3TTSModel

                _loaded["tts"] = Qwen3TTSModel.from_pretrained(
                    os.path.join(MODELS_DIR, TTS_NAME),
                    device_map="cuda:0",
                    dtype=torch.bfloat16,
                    attn_implementation="sdpa",
                )
    return _loaded["tts"]


@app.get("/health")
def health():
    return {"status": "ok", "role": ROLE, "model_loaded": _loaded[ROLE] is not None}


if ROLE == "tts":
    import soundfile as sf
    from fastapi.responses import Response

    class TTSRequest(BaseModel):
        text: str
        speaker: str = "Aiden"
        instruct: str | None = None

    @app.post("/tts")
    def tts(req: TTSRequest):
        with _model_lock:
            try:
                model = get_tts()
                kwargs = dict(text=req.text, language="English", speaker=req.speaker)
                if req.instruct:
                    kwargs["instruct"] = req.instruct
                wavs, sr = model.generate_custom_voice(**kwargs)
                buf = io.BytesIO()
                sf.write(buf, wavs[0], sr, format="WAV")
                return Response(content=buf.getvalue(), media_type="audio/wav")
            except Exception as e:  # noqa: BLE001
                raise HTTPException(status_code=500, detail=str(e)) from e

    @app.post("/warmup")
    def tts_warmup():
        with _model_lock:
            t0 = time.time()
            get_tts().generate_custom_voice(text="Hi.", language="English", speaker="Aiden")
            return {"ok": True, "elapsed": round(time.time() - t0, 2)}


if ROLE == "asr":
    import av
    from fastapi import File, UploadFile
    from fastapi.concurrency import run_in_threadpool

    def decode_audio(data: bytes) -> np.ndarray:
        """任意容器(webm/wav/mp3) -> 16kHz mono float32 [-1,1]"""
        container = av.open(io.BytesIO(data))
        resampler = av.AudioResampler(format="s16", layout="mono", rate=16000)
        chunks = []
        for frame in container.decode(audio=0):
            rf = resampler.resample(frame)
            for f in (rf if isinstance(rf, list) else [rf]):
                chunks.append(np.frombuffer(ctypes.string_at(f.planes[0].buffer_ptr, f.planes[0].buffer_size), dtype=np.int16))
        if not chunks:
            raise ValueError("no audio stream found")
        return np.concatenate(chunks).astype(np.float32) / 32768.0

    def _transcribe_turn(data: bytes) -> dict:
        pcm = decode_audio(data)
        with _model_lock:
            model = get_asr()
            t0 = time.time()
            results = model.transcribe(audio=(pcm, 16000), language="English")
            elapsed = time.time() - t0
        return {"text": results[0].text, "elapsed": round(elapsed, 2)}

    @app.post("/stt")
    async def stt(file: UploadFile = File(...)):
        try:
            data = await file.read()
            result = await run_in_threadpool(_transcribe_turn, data)
            return result
        except Exception as e:  # noqa: BLE001
            raise HTTPException(status_code=500, detail=str(e)) from e

    @app.post("/warmup")
    def asr_warmup():
        with _model_lock:
            t0 = time.time()
            silence = np.zeros(16000, dtype=np.float32)
            get_asr().transcribe(audio=(silence, 16000), language="English")
            return {"ok": True, "elapsed": round(time.time() - t0, 2)}


if ROLE == "ocr":
    import cv2
    from fastapi import File, UploadFile
    from fastapi.concurrency import run_in_threadpool
    from PIL import Image, ImageOps
    from rapidocr import RapidOCR

    def get_ocr():
        if _loaded["ocr"] is None:
            with _model_lock:
                if _loaded["ocr"] is None:
                    _loaded["ocr"] = RapidOCR(
                        params={
                            "Global.log_level": "error",
                            "Global.use_cls": False,
                            "Global.model_root_dir": os.path.join(MODELS_DIR, "rapidocr"),
                            "Det.unclip_ratio": 2.0,
                            "EngineConfig.onnxruntime.use_cuda": False,
                        }
                    )
        return _loaded["ocr"]

    def load_image(data: bytes) -> np.ndarray:
        img = ImageOps.exif_transpose(Image.open(io.BytesIO(data))).convert("RGB")
        return cv2.cvtColor(np.array(img), cv2.COLOR_RGB2BGR)

    def to_rows(result) -> list[dict]:
        if result.boxes is None or len(result.boxes) == 0:
            return []
        items = []
        for box, text, score in zip(result.boxes, result.txts, result.scores):
            xs = [float(p[0]) for p in box]
            ys = [float(p[1]) for p in box]
            items.append({"x0": min(xs), "y0": min(ys), "x1": max(xs), "y1": max(ys), "text": text, "score": float(score)})
        items.sort(key=lambda it: (it["y0"] + it["y1"]) / 2)
        rows = []
        for it in items:
            if rows:
                last = rows[-1]
                overlap = min(last["y1"], it["y1"]) - max(last["y0"], it["y0"])
                min_h = min(last["y1"] - last["y0"], it["y1"] - it["y0"])
                if overlap > 0.5 * min_h and it["x0"] >= last["x1"] - 4:
                    last["parts"].append(it)
                    last["x0"] = min(last["x0"], it["x0"])
                    last["y0"] = min(last["y0"], it["y0"])
                    last["x1"] = max(last["x1"], it["x1"])
                    last["y1"] = max(last["y1"], it["y1"])
                    continue
            rows.append({"x0": it["x0"], "y0": it["y0"], "x1": it["x1"], "y1": it["y1"], "parts": [it]})
        out = []
        for r in rows:
            parts = sorted(r["parts"], key=lambda p: p["x0"])
            out.append(
                {
                    "text": " ".join(p["text"] for p in parts),
                    "score": round(min(p["score"] for p in parts), 4),
                    "box": [round(r["x0"]), round(r["y0"]), round(r["x1"]), round(r["y1"])],
                }
            )
        return out

    def _recognize(data: bytes) -> dict:
        img = load_image(data)
        h, w = img.shape[:2]
        t0 = time.time()
        with _model_lock:
            result = get_ocr()(img)
        return {"width": w, "height": h, "lines": to_rows(result), "elapsed": round(time.time() - t0, 2)}

    @app.post("/ocr")
    async def ocr(file: UploadFile = File(...)):
        data = await file.read()
        try:
            return await run_in_threadpool(_recognize, data)
        except Exception as e:  # noqa: BLE001
            raise HTTPException(status_code=400, detail=f"ocr failed: {e}") from e

    @app.post("/warmup")
    def ocr_warmup():
        with _model_lock:
            t0 = time.time()
            get_ocr()(np.full((96, 96, 3), 255, dtype=np.uint8))
            return {"ok": True, "elapsed": round(time.time() - t0, 2)}
