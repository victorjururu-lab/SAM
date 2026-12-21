import { NextResponse } from "next/server";
import { generateText } from "ai";
import { getEffectiveAiConfigForUser, hasConfiguredLlm } from "@/lib/ai/providers/ai-config";
import {
  buildCascadeCandidates,
  createModelForProvider,
  discoverFallbackModelForProvider,
  markCandidateCooldown,
  MODEL_RETIRED_ERROR_RE,
} from "@/lib/ai/providers/registry";
import { resolveAuthenticatedUser, SamAuthError } from "@/lib/firebase/admin";
import { splitSentences } from "@/lib/ai/rag/text-analysis";

interface InlineAiRequest {
  action:
    | "SUMMARIZE_PAGE"
    | "EXTRACT_TODOS"
    | "REWRITE_TONE"
    | "FIX_GRAMMAR"
    | "TRANSLATE"
    | "CONTINUE_WRITING"
    | "DRAFT_WITH_RAG_CONTEXT"
    | "EXPLAIN_SIMPLE"
    | "FLASHCARDS"
    | "ORGANIZE_NOTES";
  text: string;
  pageTitle?: string;
  tone?: string;
  targetLanguage?: string;
  customPrompt?: string;
  ragContext?: string;
  vaultId?: string;
}

export async function POST(request: Request) {
  try {
    const user = await resolveAuthenticatedUser(request);
    const { effective: cfg } = await getEffectiveAiConfigForUser(user.uid);
    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Corpo da requisição JSON inválido." },
        { status: 400 }
      );
    }
    if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
      return NextResponse.json(
        { error: "Formato de requisição inválido." },
        { status: 400 }
      );
    }
    const body = rawBody as InlineAiRequest;
    if (body.text !== undefined && typeof body.text !== "string") {
      return NextResponse.json(
        { error: "O campo 'text' deve ser uma string." },
        { status: 400 }
      );
    }
    const sourceText = (body.text ?? "").trim();

    if (
      typeof body.vaultId === "string" &&
      body.vaultId &&
      cfg.preferences.blockedVaultIds.includes(body.vaultId)
    ) {
      return NextResponse.json(
        {
          error:
            "Este cofre está marcado como Privado nas configurações da IA. Desmarque a proteção para usar a IA na nuvem aqui.",
          privacyBlocked: true,
        },
        { status: 403 }
      );
    }

    const safePageTitle =
      typeof body.pageTitle === "string" ? body.pageTitle.trim().slice(0, 300) : "";
    const safeTone =
      typeof body.tone === "string" && body.tone.trim()
        ? body.tone.trim().slice(0, 80)
        : "claro e natural";
    const safeTargetLang =
      typeof body.targetLanguage === "string" && body.targetLanguage.trim()
        ? body.targetLanguage.trim().slice(0, 60)
        : "Inglês";
    const safeCustomPrompt =
      typeof body.customPrompt === "string" ? body.customPrompt.trim().slice(0, 1200) : "";
    const safeRagContext =
      typeof body.ragContext === "string" ? body.ragContext.slice(0, 16000) : "";

    const instructions: Record<InlineAiRequest["action"], string> = {
      SUMMARIZE_PAGE:
        "Resuma de forma clara, simples e direta o conteúdo desta nota em 3 a 5 tópicos curtos.",
      EXTRACT_TODOS:
        "Extraia todas as tarefas acionáveis do texto, retornando uma tarefa por linha começando com '- [ ] '.",
      REWRITE_TONE: `Reescreva o texto mantendo o significado fiel, adotando um tom ${safeTone}.`,
      FIX_GRAMMAR:
        "Corrija ortografia, gramática, pontuação e clareza do texto mantendo o idioma original e o jeito natural do autor. Retorne apenas o texto corrigido.",
      TRANSLATE: `Traduza o texto fielmente para ${safeTargetLang}, preservando intactos quaisquer links no formato [[Nome da Nota]] e a formatação. Retorne apenas a tradução.`,
      CONTINUE_WRITING:
        "Continue escrevendo o próximo parágrafo imitando o estilo, o tom e o vocabulário do texto acima.",
      DRAFT_WITH_RAG_CONTEXT: `Escreva um rascunho bem estruturado atendendo ao pedido: "${safeCustomPrompt}". Use como base apenas os fatos presentes nas notas abaixo quando relevantes:\n${safeRagContext}`,
      EXPLAIN_SIMPLE:
        "Explique o conteúdo abaixo de um jeito bem simples, como se estivesse explicando para alguém de 12 anos, dando um exemplo prático do dia a dia.",
      FLASHCARDS:
        "Crie de 4 a 6 cartões de estudo (Pergunta e Resposta) baseados exclusivamente no texto abaixo, no formato:\nP: ...\nR: ...",
      ORGANIZE_NOTES:
        "Transforme o texto desorganizado abaixo em uma nota limpa com subtítulos (##), tópicos curtos (- ) e tarefas (- [ ] ) quando houver ações.",
    };

    const actionInstruction =
      typeof body.action === "string" && Object.hasOwn(instructions, body.action)
        ? instructions[body.action]
        : null;
    if (!actionInstruction) {
      return NextResponse.json({ error: "Ação de escrita inválida." }, { status: 400 });
    }

    let manualProviderFailed = false;
    let lastProviderError: string | undefined;
    if (hasConfiguredLlm(cfg)) {
      const candidates = buildCascadeCandidates(cfg);
      const memHint = cfg.memories.length
        ? `\nPreferências do usuário: ${cfg.memories.map((m) => m.text).join("; ")}`
        : "";
      const system = `Você é o assistente de escrita do SAM. Fale em português natural (exceto quando traduzir), sem jargões técnicos, respondendo diretamente com o texto final pronto para inserir na nota.${memHint}`;
      const prompt = `${actionInstruction}\n\nTÍTULO DA NOTA: ${safePageTitle}\nCONTEÚDO:\n${sourceText.slice(0, 12000)}`;

      for (const cand of candidates) {
        let model = cand.model;
        let modelId = cand.modelId;
        const ac = new AbortController();
        const timer = setTimeout(() => ac.abort(), 22000);
        try {
          const { text } = await generateText({
            model,
            system,
            prompt,
            abortSignal: ac.signal,
          });
          if (text.trim()) {
            return NextResponse.json({ output: text.trim(), usedProvider: cand.provider });
          }
        } catch (candErr) {
          const msg = candErr instanceof Error ? candErr.message : String(candErr);
          lastProviderError = msg.slice(0, 160);
          if (MODEL_RETIRED_ERROR_RE.test(msg)) {
            const discovered = await discoverFallbackModelForProvider(
              cand.provider,
              cand.apiKey,
              [modelId]
            );
            if (discovered) {
              const retryAc = new AbortController();
              const retryTimer = setTimeout(() => retryAc.abort(), 22000);
              try {
                modelId = discovered;
                model = createModelForProvider(cand.provider, cand.apiKey, discovered);
                const { text } = await generateText({
                  model,
                  system,
                  prompt,
                  abortSignal: retryAc.signal,
                });
                if (text.trim()) {
                  return NextResponse.json({ output: text.trim(), usedProvider: cand.provider });
                }
              } catch {
                // segue para próximo candidato
              } finally {
                clearTimeout(retryTimer);
              }
            }
          }
          if (cfg.provider === "auto") {
            markCandidateCooldown(cand.provider, modelId, 60 * 1000);
          } else {
            manualProviderFailed = true;
          }
        } finally {
          clearTimeout(timer);
        }
      }
    }

    // Motor local imediato quando sem chave externa
    let output = sourceText;
    switch (body.action) {
      case "SUMMARIZE_PAGE": {
        const sentences = splitSentences(sourceText)
          .filter((s) => s.length > 15)
          .slice(0, 4);
        output =
          sentences.length > 0
            ? `Resumo (${body.pageTitle ?? "Nota"}):\n` +
              sentences.map((s) => `• ${s}`).join("\n")
            : `Resumo: ${sourceText.slice(0, 220)}`;
        break;
      }
      case "EXTRACT_TODOS": {
        const lines = sourceText
          .split(/\n+|(?<=[.;])\s+/)
          .map((l) => l.trim())
          .filter((l) => l.length > 8)
          .slice(0, 6);
        output =
          lines.length > 0
            ? lines.map((l) => `- [ ] ${l.replace(/^[-•*]\s*/, "")}`).join("\n")
            : `- [ ] Revisar pontos principais de ${body.pageTitle ?? "sua nota"}`;
        break;
      }
      case "REWRITE_TONE": {
        const tone = body.tone ?? "Claro";
        if (/concis/i.test(tone)) {
          output = splitSentences(sourceText).slice(0, 2).join(" ");
        } else {
          output = sourceText.charAt(0).toUpperCase() + sourceText.slice(1);
        }
        break;
      }
      case "FIX_GRAMMAR": {
        output = sourceText
          .replace(/\s+/g, " ")
          .replace(/\s+([,.;:!?])/g, "$1")
          .trim();
        if (output && !/[.!?]$/.test(output)) output += ".";
        if (output) output = output.charAt(0).toUpperCase() + output.slice(1);
        break;
      }
      case "TRANSLATE": {
        const lang = body.targetLanguage ?? "Inglês";
        output = `[Conecte uma chave de IA em ⚙️ no chat para tradução automática completa para ${lang}]\n\n${sourceText}`;
        break;
      }
      case "CONTINUE_WRITING": {
        output = `${sourceText}\n\nPróximos pontos para complementar esta nota:\n• Detalhar os itens mais importantes\n• Definir prazos ou lembretes se necessário`;
        break;
      }
      case "EXPLAIN_SIMPLE": {
        const parts = splitSentences(sourceText).slice(0, 3);
        output = `Em palavras simples:\n${parts.map((p) => `• ${p}`).join("\n")}`;
        break;
      }
      case "FLASHCARDS": {
        const parts = splitSentences(sourceText).filter((s) => s.length > 18).slice(0, 4);
        output =
          parts.length > 0
            ? parts
                .map(
                  (p, i) =>
                    `P${i + 1}: O que você anotou sobre "${p.split(" ").slice(0, 4).join(" ")}…"?\nR${i + 1}: ${p}`
                )
                .join("\n\n")
            : "Escreva mais alguns tópicos na nota para gerar cartões de estudo.";
        break;
      }
      case "ORGANIZE_NOTES": {
        const parts = splitSentences(sourceText).slice(0, 8);
        output = `## Pontos principais\n${parts.map((p) => `- ${p}`).join("\n")}\n\n## Próximos passos\n- [ ] Revisar os tópicos acima`;
        break;
      }
      case "DRAFT_WITH_RAG_CONTEXT": {
        const ctxPreview = body.ragContext
          ? `\n\nBaseado nas suas notas:\n${body.ragContext.slice(0, 420)}`
          : "";
        output = `${body.customPrompt || "Rascunho"}:\n• Ideia principal\n• Detalhes importantes${ctxPreview}`;
        break;
      }
    }

    return NextResponse.json({
      output,
      usedProvider: "local-fallback",
      ...(manualProviderFailed
        ? {
            warning: `O provedor selecionado (${cfg.provider}) falhou${lastProviderError ? `: ${lastProviderError}` : ""}. Retornei uma sugestão local.`,
          }
        : {}),
    });
  } catch (err) {
    if (err instanceof SamAuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Erro no assistente de escrita.",
      },
      { status: 500 }
    );
  }
}
