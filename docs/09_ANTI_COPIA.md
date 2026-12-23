# Proteção anti-cópia — o que existe e o que não existe

## Verdade primeiro

Usuário autorizado (com MFA) sempre consegue **ver a tela** e descrever ou
copiar conceitos manualmente, com ou sem IA. Não existe proteção absoluta
contra isso em um sistema web. O objetivo aqui é outro:

1. **Elevar o custo** da leitura rápida automatizada (IA/headless varrendo
   telas, APIs e exportações para reconstruir a arquitetura).
2. **Deixar rastro** de quem fez isso (auditoria + marca d'água por sessão).
3. **Fechar os vazamentos gratuitos** (source maps, indexação, headers).

## ⚠️ Ação manual urgente fora do código: repositório público

Na data desta entrega, `PSCS-INFORMATICA-LTDA/logistics-ai-erp` estava
**público** no GitHub. Qualquer pessoa/IA lê código, migrations, docs de
arquitetura e regras de negócio **sem login nenhum** — é de longe o maior
vazamento, maior que qualquer tela. Tornar o repositório **privado**
(Settings → General → Danger Zone → Change visibility) é a proteção nº 1.
Isso não foi feito por código porque muda acesso de colaboradores/integrações
(Vercel/Cursor) e precisa da decisão do dono. Atenção: quem já clonou mantém
a cópia; privado impede leitura futura.

## O que foi implementado

- **Source maps de produção desligados** (`productionBrowserSourceMaps: false`)
  e `poweredByHeader: false`.
- **Headers de segurança** em todas as rotas: `nosniff`, `X-Frame-Options:
  SAMEORIGIN`, `Referrer-Policy`, `Permissions-Policy`, `X-Robots-Tag:
  noindex…` e **CSP em report-only** (ver abaixo).
- **`robots.txt` bloqueando tudo** + metadata `robots: noindex` — sistema
  fechado de clientes não deve ser indexado/varrido.
- **Rate limit + detecção de leitura em massa** no middleware, só em rotas
  autenticadas sensíveis (telas do menu e APIs internas), por usuário+IP:
  90 páginas/min, 240 chamadas de API/min, 24 telas distintas em 2 min
  (varredura do menu). Prefetch do Next não conta (senão todo usuário
  legítimo pareceria scanner). Excesso → HTTP 429 com `Retry-After`.
  User-agent de automação (headless, puppeteer, python-requests…) não bloqueia
  sozinho, mas entra na auditoria.
- **Auditoria de anomalia**: log estruturado `pscs.anti_copy` (Vercel) e,
  quando a migration `086_security_access_events.sql` estiver aplicada,
  registro em `security_access_events` (usuário, empresa, rota, motivos,
  marca d'água). Sem a migration, degrada só para o log — nada quebra.
- **Marca d'água por sessão** (usuário+empresa+dia, sem expor UUID): overlay
  praticamente invisível nas telas autenticadas, rodapé discreto com aviso
  proprietário e token da sessão, e aba oculta `_pscs_origem` + metadados na
  exportação Excel do dashboard. Screenshot/HTML/arquivo vazado identifica a
  sessão de origem.
- **LICENSE/NOTICE proprietários** na raiz: acesso autorizado é licença de
  uso, não permissão para replicar a estrutura.

## O que ficou de fora, e por quê

- **CSP bloqueante**: ficou report-only. O app integra Supabase, Asaas,
  Google Vision/QualP/CIOT e OCR no browser; bloquear sem período de
  observação pode quebrar produção. Promover depois de observar relatórios.
- **Rate limit distribuído (Redis/WAF)**: o atual é em memória por instância
  serverless — primeira barreira, contornável com muitas instâncias/IPs.
  Vercel Firewall/BotID é o próximo passo se houver abuso real.
- **Bloqueio de headless por fingerprint**: falso positivo quebra uso
  legítimo (webviews, testes). Hoje é só sinal de auditoria.
- **Ofuscação de bundle / anti-devtools / bloqueio de botão direito**:
  custo alto, ganho baixo, quebra suporte e acessibilidade. Bundle minificado
  sem source map já não entrega o fonte original.
- **Bump da versão dos termos de licença** (`license-terms.ts`): mudaria o
  aceite vigente dos clientes; decisão comercial/jurídica do dono. O aviso
  proprietário já aparece no rodapé de todas as telas autenticadas.
- **Repositório privado**: ver seção acima — decisão do dono no GitHub.

## Como ver em produção

1. Abrir o sistema logado: rodapé discreto com aviso PSCS e `Sessão PSCS-…`.
2. `https://<dominio>/robots.txt` → `Disallow: /`.
3. DevTools → Network → documento: headers `x-robots-tag`, `x-frame-options`,
   `content-security-policy-report-only`; nenhum `.map` em `/_next/static`.
4. Exportar o dashboard em Excel: aba oculta `_pscs_origem` com o token.
5. Varrer telas rápido demais com automação → 429 e evento `pscs.anti_copy`
   nos logs da Vercel (e em `security_access_events` após a migration 086).
