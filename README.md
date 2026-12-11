# App do selo Músicas que Evangelizam

Web app (PWA) para gerir o selo: faixas por frente e por etapa (da origem ao lançamento), direitos, calendário de lançamentos, pendências e números (streaming, Instagram e YouTube).

## Como funciona
- **Login:** e-mail e senha (Firebase Authentication). No primeiro acesso, a pessoa toca em Criar conta.
- **Acesso:** e-mail na coleção `allowed` entra direto, com o papel definido ali (`editor` ou `leitor`). Os demais ficam como pedido até a Janaine liberar na aba Equipe.
- **Administradora:** só `janaine@janainepavani.com` com e-mail confirmado. Vê a aba Equipe: pedidos, papel de cada pessoa, adicionar e remover.
- **Só leitura:** vê tudo, mas não aparecem botões de criar, editar ou excluir. As regras do Firestore também bloqueiam.

## Dados (Firestore)
- `frentes/{id}`: nome, ordem
- `faixas/{id}`: titulo, letra, temas (lista), drive (link da pasta), arquivos [{nome, tipo (`ouvir` | `master` | `outro`), path, url, tam}], frente (id), projeto, artista, compositor, tipo, etapa (0 a 5: Origem, Curadoria, Pós-produção, Aprovação, Preparação, Lançado), direitos (0 pendente, 1 em liberação, 2 liberado), data (AAAA-MM-DD), notas, criado
- `pend/{id}`: texto, area, prazo, feito, criado
- `nums/{id}`: metrica, data, valor, nota
- `allowed/{email}`: role (`editor` | `leitor`), addedAt
- `users/{uid}`: email, status (`pending` | `active` | `blocked`), createdAt

## Transcrição da letra
O botão Transcrever usa o Whisper (modelo `Xenova/whisper-small`, via transformers.js) rodando no navegador de quem usa. Nada é enviado para fora. Na primeira vez o navegador baixa o modelo (cerca de 250 MB) e guarda. Para transcrever os áudios já enviados ao app, o bucket precisa de CORS: no Cloud Shell, `gsutil cors set cors.json gs://selo-mqe.firebasestorage.app`.

## Publicar
1. Colar o `firebaseConfig` do projeto em `firebase-config.js`.
2. Regras: copiar `firestore.rules` no console do Firebase (Firestore Database, aba Regras) e `storage.rules` (Storage, aba Regras) e publicar.
   Storage: ativar no plano Blaze (já ativo), região southamerica-east1. Os áudios ficam em `faixas/{id}/`.
3. Hospedagem: GitHub Pages deste repositório (branch main, pasta raiz).
4. Endereço: `musicasqueevangelizam.janainepavani.com` (arquivo CNAME). No DNS do domínio, registro CNAME `musicasqueevangelizam` apontando para `janainepavani.github.io`. No GitHub Pages, marcar Enforce HTTPS.
5. Firebase Authentication, Configurações, Domínios autorizados: adicionar `musicasqueevangelizam.janainepavani.com` e `janainepavani.github.io`.
6. Primeiro acesso da Janaine: criar conta, confirmar o e-mail e, na aba Equipe, escolher o arquivo `dados-iniciais.json` (fica fora do repositório, porque o repositório é público).
