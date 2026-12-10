# Gatilho "Olá Taylor": escuta o microfone padrão com Vosk (gramática restrita, offline) e imprime uma linha JSON por evento.
# Uso: python ouvinte.py --modelo <pasta do modelo vosk>
# stdout só com JSON: {"pronto":true}, {"evento":"despertar"|"parar"|"nome","conf":0..1} ou {"erro":"..."} (e sai 1).
import argparse
import json
import queue
import sys

GRAMATICA = ["olá taylor", "oi taylor", "taylor para", "taylor", "[unk]"]
# Gramática restrita "puxa" qualquer som para a palavra mais parecida: só aceita com confiança alta em todas as palavras.
# "taylor" sozinho é o mais fácil de dar falso positivo (barulho, a própria Taylor na caixa de som): exige mais.
def saida(obj):
    print(json.dumps(obj, ensure_ascii=False), flush=True)


CONF_TAYLOR = 0.85  # certeza mínima na palavra "taylor" para despertar e parar (abrem conversa / param o trabalho)
# "taylor" sozinho só reabre o microfone: aceita com menos certeza (no microfone real veio entre 0,5 e 0,98).
# Enquanto ela fala, a tela exige CONF_TAYLOR (a voz dela na caixa de som não pode calá-la): por isso o evento leva "conf".
CONF_NOME = 0.45
CONF_SAUDACAO = 0.5  # "olá"/"oi" vêm com menos certeza (o próprio teste deu 0,74 para "olá")


def evento(texto, resultado=None):
    """Texto do Vosk (com ou sem as palavras e a certeza de cada uma) -> despertar | parar | nome | None.
    Ignora o ruído em volta ([unk]): "taylor [unk]" ainda é o nome."""
    if resultado is not None and resultado.get("result"):
        palavras = [(w.get("word", ""), w.get("conf", 0)) for w in resultado["result"]]
    else:
        palavras = [(w, 1.0) for w in texto.split()]
    uteis = [(w, c) for w, c in palavras if w != "[unk]"]
    nomes = [w for w, _ in uteis]
    if "taylor" not in nomes:
        return None
    i = nomes.index("taylor")
    conf = uteis[i][1]
    if conf < CONF_NOME:
        return None
    antes = uteis[i - 1] if i > 0 else None
    depois = uteis[i + 1] if i + 1 < len(uteis) else None
    if conf >= CONF_TAYLOR and antes and antes[0] in ("olá", "oi") and antes[1] >= CONF_SAUDACAO:
        return "despertar"
    if conf >= CONF_TAYLOR and depois and depois[0] == "para":
        return "parar"
    return "nome"


def certeza(resultado):
    """Certeza da palavra "taylor" no resultado do Vosk (1.0 se veio sem as palavras)."""
    for w in (resultado or {}).get("result") or []:
        if w.get("word") == "taylor":
            return round(float(w.get("conf", 0)), 3)
    return 1.0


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
                        saida({"evento": ev, "conf": certeza(r)})
    except KeyboardInterrupt:
        sys.exit(0)
    except Exception as e:  # sem microfone, modelo ausente etc.
        saida({"erro": str(e)})
        sys.exit(1)


if __name__ == "__main__":
    main()
