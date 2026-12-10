"""Motor de voz da Taylor: XTTS-v2 clonado, falando o protocolo de linhas JSON da PontePc.

Uso: python taylor.py --ref <wav> [--speed 1.2] [--temperatura 0.65]
stdout só com JSON (logs e avisos vão para stderr).
"""
import argparse
import json
import os
import sys

# garante que nada além do protocolo escreva no stdout
_saida = sys.stdout
sys.stdout = sys.stderr
# pipes no Windows usam a codificação da locale: fixa UTF-8 (protocolo da PontePc)
sys.stdin.reconfigure(encoding="utf-8")
_saida.reconfigure(encoding="utf-8")
sys.stderr.reconfigure(encoding="utf-8", errors="replace")
os.environ["COQUI_TOS_AGREED"] = "1"

SILENCIO_S = 0.18
TAXA = 24000


def emitir(obj):
    _saida.write(json.dumps(obj, ensure_ascii=False) + "\n")
    _saida.flush()


def carregar(ref):
    import torch
    from TTS.api import TTS

    dispositivo = "cuda" if torch.cuda.is_available() else "cpu"
    tts = TTS("tts_models/multilingual/multi-dataset/xtts_v2").to(dispositivo)
    modelo = tts.synthesizer.tts_model
    latente, embedding = modelo.get_conditioning_latents(audio_path=[ref])
    return modelo, latente, embedding


def sintetizar(modelo, latente, embedding, frase, speed, temperatura):
    saida = modelo.inference(
        frase, "pt", latente, embedding, speed=speed, temperature=temperatura
    )
    return saida["wav"]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--ref", required=True)
    ap.add_argument("--speed", type=float, default=1.2)
    ap.add_argument("--temperatura", type=float, default=0.65)
    args = ap.parse_args()

    import numpy as np
    import soundfile as sf

    modelo, latente, embedding = carregar(args.ref)
    sintetizar(modelo, latente, embedding, "Olá", args.speed, args.temperatura)  # aquece
    emitir({"pronto": True})

    for linha in sys.stdin:
        linha = linha.strip()
        if not linha:
            continue
        id_ = None
        try:
            msg = json.loads(linha)
            id_ = msg.get("id")
            cmd = msg.get("cmd")
            if cmd == "ping":
                emitir({"id": id_, "ok": True, "r": "pong"})
            elif cmd == "falar":
                frases = [str(f) for f in msg.get("frases") or [] if str(f).strip()]
                arquivo = msg["arquivo"]
                if not frases:
                    raise ValueError("sem frases")
                pausa = np.zeros(int(TAXA * SILENCIO_S), dtype=np.float32)
                partes = []
                for i, f in enumerate(frases):
                    if i:
                        partes.append(pausa)
                    partes.append(
                        np.asarray(
                            sintetizar(modelo, latente, embedding, f, args.speed, args.temperatura),
                            dtype=np.float32,
                        )
                    )
                audio = np.concatenate(partes)
                sf.write(arquivo, audio, TAXA, subtype="PCM_16")
                emitir({"id": id_, "ok": True, "r": {"arquivo": arquivo, "duracao": round(len(audio) / TAXA, 3)}})
            else:
                emitir({"id": id_, "ok": False, "erro": f"comando desconhecido: {cmd}"})
        except Exception as e:  # um erro não derruba o motor
            emitir({"id": id_, "ok": False, "erro": str(e)})


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        emitir({"erro": str(e)})
        sys.exit(1)
