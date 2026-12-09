# Gatilho "Olá Taylor": escuta o microfone padrão com Vosk (gramática restrita, offline) e imprime uma linha JSON por evento.
# Uso: python ouvinte.py --modelo <pasta do modelo vosk>
# stdout só com JSON: {"pronto":true}, {"evento":"despertar"|"parar"|"nome"} ou {"erro":"..."} (e sai 1).
import argparse
import json
import queue
import sys

GRAMATICA = ["olá taylor", "oi taylor", "taylor para", "taylor", "[unk]"]


def saida(obj):
    print(json.dumps(obj, ensure_ascii=False), flush=True)


def evento(texto):
    t = " ".join(texto.split())
    if t in ("olá taylor", "oi taylor"):
        return "despertar"
    if t == "taylor para":
        return "parar"
    if t == "taylor":
        return "nome"
    return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--modelo", required=True)
    args = ap.parse_args()
    try:
        import sounddevice as sd
        from vosk import KaldiRecognizer, Model, SetLogLevel

        SetLogLevel(-1)
        modelo = Model(args.modelo)
        rec = KaldiRecognizer(modelo, 16000, json.dumps(GRAMATICA, ensure_ascii=False))
        fila = queue.Queue()

        def aoReceber(dados, frames, tempo, status):
            fila.put(bytes(dados))

        with sd.RawInputStream(samplerate=16000, blocksize=4000, dtype="int16", channels=1, callback=aoReceber):
            saida({"pronto": True})
            while True:
                if rec.AcceptWaveform(fila.get()):
                    ev = evento(json.loads(rec.Result()).get("text", ""))
                    if ev:
                        saida({"evento": ev})
    except KeyboardInterrupt:
        sys.exit(0)
    except Exception as e:  # sem microfone, modelo ausente etc.
        saida({"erro": str(e)})
        sys.exit(1)


if __name__ == "__main__":
    main()
