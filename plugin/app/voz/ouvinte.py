# Gatilho "Olá Taylor": escuta o microfone padrão com Vosk (gramática restrita, offline) e imprime uma linha JSON por evento.
# Uso: python ouvinte.py --modelo <pasta do modelo vosk>
# stdout só com JSON: {"pronto":true}, {"evento":"despertar"|"parar"|"nome"} ou {"erro":"..."} (e sai 1).
import argparse
import json
import queue
import sys

GRAMATICA = ["olá taylor", "oi taylor", "taylor para", "taylor", "[unk]"]
# Gramática restrita "puxa" qualquer som para a palavra mais parecida: só aceita com confiança alta em todas as palavras.
# "taylor" sozinho é o mais fácil de dar falso positivo (barulho, a própria Taylor na caixa de som): exige mais.
CONF_MIN = 0.85
CONF_NOME = 0.97


def saida(obj):
    print(json.dumps(obj, ensure_ascii=False), flush=True)


def confiante(resultado, minimo):
    palavras = resultado.get("result") or []
    return bool(palavras) and all(p.get("conf", 0) >= minimo for p in palavras)


def evento(texto, resultado=None):
    t = " ".join(texto.split())
    if resultado is not None and not confiante(resultado, CONF_NOME if t == "taylor" else CONF_MIN):
        return None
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
        rec.SetWords(True)
        fila = queue.Queue()

        def aoReceber(dados, frames, tempo, status):
            fila.put(bytes(dados))

        with sd.RawInputStream(samplerate=16000, blocksize=4000, dtype="int16", channels=1, callback=aoReceber):
            saida({"pronto": True})
            while True:
                if rec.AcceptWaveform(fila.get()):
                    r = json.loads(rec.Result())
                    ev = evento(r.get("text", ""), r)
                    if ev:
                        saida({"evento": ev})
    except KeyboardInterrupt:
        sys.exit(0)
    except Exception as e:  # sem microfone, modelo ausente etc.
        saida({"erro": str(e)})
        sys.exit(1)


if __name__ == "__main__":
    main()
