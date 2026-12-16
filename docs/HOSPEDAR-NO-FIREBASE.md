# Como Hospedar o SAM no Firebase (usando seu Google Developer Program)

Este guia foi feito para colocar o **SAM** na internet com **Login com Google**, **salvamento na nuvem (Firestore)** e **IA com Gemini** usando os benefícios do seu **Google Developer Program**.

---

## Passo 1 — Ative seus créditos do Google Developer Program
1. Acesse [developers.google.com/program](https://developers.google.com/program) com a mesma conta Google da sua assinatura do Gemini.
2. Na aba de benefícios, resgate os **créditos mensais do Google Cloud** (ex.: \$10/mês no Google AI Pro).
3. No Google Cloud Billing, crie um **alerta de orçamento** (por exemplo, avisar ao atingir \$5) para ter tranquilidade total.

---

## Passo 2 — Crie o projeto no Firebase
1. Acesse o [Console do Firebase](https://console.firebase.google.com/) e clique em **Criar projeto** (ex.: `meu-sam`).
2. Ative o plano **Blaze** usando a conta de faturamento que recebeu seus créditos.
3. No menu lateral esquerdo do Firebase:
   - **Authentication → Vamos começar → Google → Ativar → Salvar** (isso libera o botão *"Entrar com Google"*).
   - **Firestore Database → Criar banco de dados → Modo de produção** (escolha a região `southamerica-east1` — São Paulo — para ficar mais rápido no Brasil).
   - Ainda no Firestore, clique na aba **Regras** e cole o conteúdo do arquivo `firestore.rules` deste projeto, depois clique em **Publicar**.
4. Vá em **Configurações do Projeto (⚙️) → Seus aplicativos → ícone Web (`</>`)**, dê o nome `SAM` e copie os 5 campos que aparecem:
   - `apiKey`
   - `authDomain`
   - `projectId`
   - `storageBucket`
   - `appId`

---

## Passo 3 — Preencha o `apphosting.yaml`
Abra o arquivo `X:\sam\apphosting.yaml`, descomente as linhas `NEXT_PUBLIC_FIREBASE_*` e cole os 5 valores copiados no Passo 2:

```yaml
  - variable: NEXT_PUBLIC_FIREBASE_API_KEY
    value: "AIza..."
    availability: [BUILD, RUNTIME]
  - variable: NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN
    value: "meu-sam.firebaseapp.com"
    availability: [BUILD, RUNTIME]
  - variable: NEXT_PUBLIC_FIREBASE_PROJECT_ID
    value: "meu-sam"
    availability: [BUILD, RUNTIME]
  - variable: NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET
    value: "meu-sam.firebasestorage.app"
    availability: [BUILD, RUNTIME]
  - variable: NEXT_PUBLIC_FIREBASE_APP_ID
    value: "1:123456789:web:abcdef"
    availability: [BUILD, RUNTIME]
```

> **Quer que o site seja só seu?** Descomente também `SAM_ALLOWED_EMAILS` e coloque seu Gmail. Qualquer outra pessoa que tentar entrar verá uma mensagem dizendo que o acesso é privado.

---

## Passo 4 — Coloque no ar com o Firebase App Hosting
1. Suba a pasta `X:\sam` para um repositório privado no seu **GitHub** (o `.gitignore` já protege suas pastas locais `.data`, `.cache` e `Cofres`).
2. No Console do Firebase, clique em **App Hosting → Vamos começar**.
3. Conecte seu repositório do GitHub, escolha a branch principal (`main`) e clique em **Concluir e implantar**.
4. Em poucos minutos, o Firebase compila o SAM automaticamente e entrega seu link seguro `https://...hosted.app`!
5. **Importante:** copie o domínio gerado (sem `https://`) e adicione em **Authentication → Settings → Domínios autorizados** no Firebase para o botão *"Entrar com Google"* funcionar no site publicado.

---

## Passo 5 — Ative o Gemini real dentro do SAM
Você tem duas formas simples (escolha a que preferir):
- **Pela própria interface do SAM (mais fácil):** abra o site publicado, faça login, clique na engrenagem **`⚙️`** no topo do chat do Assistente, escolha **Google Gemini** e cole sua chave do [Google AI Studio](https://aistudio.google.com/apikey).
- **Ou no servidor (para valer para todos os usuários):** rode no terminal:
  ```bash
  firebase apphosting:secrets:set GOOGLE_GENERATIVE_AI_API_KEY
  ```
  e descomente a linha `secret: GOOGLE_GENERATIVE_AI_API_KEY` no `apphosting.yaml`.

---

## No seu computador (Disco X:) nada muda!
Enquanto você rodar o SAM localmente sem configurar `NEXT_PUBLIC_FIREBASE_*`, ele continua funcionando 100% offline no seu Disco `X:` (`X:\sam\.data` e `X:\sam\Cofres`) sem pedir login.
