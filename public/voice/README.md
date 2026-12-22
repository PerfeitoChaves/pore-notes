# Vozes do pore.

`packs.json` é o catálogo das vozes neurais que o app baixa quando alguém pede. O Android
(`PoreNeural.java`) e o servidor do computador (`desktop/neural-voice.mjs`) leem este mesmo
arquivo. Cada download é fixado em um commit do Hugging Face e conferido pelo SHA-256.

`espeak-ng-data/` traz só o que o espeak-ng precisa para português, inglês e espanhol, tirado de
`csukuangfj/kokoro-multi-lang-v1_0`. O espeak-ng é **GPL-3.0**: não é problema para uso próprio,
mas distribuir o app publicamente obriga a cumprir essa licença.

Licença das vozes: Kokoro é Apache 2.0, Faber é CC0 e Dii não
permite uso comercial (o cartão original diz CC BY-NC-ND 4.0, e o do espelho, CC BY-NC-SA 4.0).
