# IA que só afirma com fonte

Plano de 06/12/2026. Parte de uma conversa do Josias com o ChatGPT sobre como impedir que a IA do Decreta use o que aprendeu no treinamento como se fosse fonte de direito. Organiza as ideias da conversa, compara com o que o Decreta já faz, lista as fontes oficiais que dá para consultar e propõe fases pequenas. É só plano: nada aqui foi implementado.

## Como ler

Cada afirmação sobre fonte externa leva uma marca:

- **[F]** conferido hoje, 06/12/2026, direto na fonte (pedido HTTP ou leitura da página).
- **[F2]** veio de resumo de busca, imprensa ou do próprio fornecedor, sem conferência na fonte.
- **[I]** inferência minha.

O que se diz sobre o código do Decreta foi lido no repositório hoje. Os nomes são de função e de arquivo, sem número de linha, porque outra sessão está alterando `packages/ia/src/assistente.ts` e `apps/api/src/rotas/ia.ts` neste momento (a MP-5, seção 7).

A conversa foi lida pelo link compartilhado. Ele começa no meio da conversa e a última resposta do ChatGPT está cortada ("Isso exige que o próprio backend só aceite"). O que veio antes e depois não entrou neste plano.

## Como executar

Decisão do Josias em 06/12/2026: todo o plano será implementado com o modelo Opus. Este documento foi escrito para ser lido sem a conversa que o gerou. Quem for executar:

- Faz uma fase por vez, na ordem da seção 6. Cada fase diz os arquivos, como o servidor obriga a fonte e como testar.
- Lê a seção 5 antes de qualquer fase: é a regra que nenhuma entrega pode enfraquecer.
- Segue as decisões da seção 11. O que está marcado "em aberto" não se decide sozinho: pergunta ao Josias.
- Não começa a fase 3 antes de a MP-5 estar no repositório (seção 7).
- Escreve o teste antes do código e roda `bun test`. Depois da fase 0, roda `bun run avaliar` ao fim de cada fase e compara com o número anterior.
- Confere no código o que este plano afirma antes de se apoiar nele: os nomes de função são de 06/12/2026 e podem ter mudado.
- Mantém todo texto visível em português do Brasil, com acentuação, e não usa dado real de cliente em teste nem em caso do conjunto-ouro.

## Andamento

Em 06/12/2026, no `main` e no decreta.site:

- **Feitas:** fases 0, 1, 2, 3, 4, 5, 6, 7 e 8a. Entraram também o acabamento da fase 5 (formas novas no extrator e marcas em amarelo), o rascunho automático e o julgado inserido verificados, e a Lei 8.213/1991 no acervo, já que a remissão "(Vide ...)" não derruba mais a lei.
- **Dependem de pessoa:** 8b (súmulas e OJs do TST copiadas à mão; o site proíbe robô) e 9 (o gabarito do experimento é feito por advogado, e o gateway precisa estar acessível).
- **Pedem plano próprio:** 8c (ementas e íntegras do STJ).
- **Fora por decisão:** 8d (fonte paga).
- **Não verificado:**
  - `bun run avaliar` não rodou: o gateway desta máquina não responde.
  - As telas novas não foram abertas no navegador. Os testes de tela passam.
  - O extrator não lê parágrafo com letra ("§ 6º-A") nem alínea: essas citações saem "não verificada".
- **Atenção nos testes de tela:** eles rodam contra o `dist` compilado (`vite preview`). Compile a web (`bun run web:build`) antes de rodar.

## Resumo

1. O Decreta já cumpre a regra da conversa para **jurisprudência**: a IA não escreve número de súmula, tema ou processo. Ela aponta a chave de um documento que o servidor recuperou, e o servidor monta a citação do banco e põe o selo.
2. A regra **não** vale ainda para **artigo de lei** nem para **afirmação jurídica sem citação**. Nesses dois casos o que existe é um pedido no prompt ("cite o artigo só quando tiver certeza"). A conferência de artigo vem depois, por um botão, e nada depende dela.
3. O Perguntar tem um recuo escrito para o treinamento: quando o acervo não tem a resposta, as instruções mandam explicar "a posição que costuma prevalecer". É o contrário do que a conversa pede.
4. As fontes oficiais de lei são gratuitas, mas desiguais: o normas.leg.br entrega o CPC artigo por artigo, com as versões datadas de cada um **[F]**. Das 11 normas testadas hoje, só CF, CPC e CC vêm assim; as outras (CLT e CDC entre elas) vêm só como texto compilado, que o Decreta teria de separar em artigos. Para acórdão não há fonte oficial única: STJ tem dados abertos, STF e TST não têm API utilizável.
5. A proposta são nove fases pequenas e um experimento (fase 9). As quatro primeiras (medir, verificar a peça sozinha, leis no acervo, Perguntar cita lei por chave) já fecham a maior parte da lacuna sem fonte paga.
6. "Jev" e "Decisions API", citados na MP-5, são **IA de decisão**: modelos que devolvem uma escolha com probabilidade, em vez de texto (seção 4.4). Não pesquisam nem substituem fonte. Servem para os passos em que o Decreta hoje usa um modelo de texto como juiz: o roteamento da MP-5, "o trecho sustenta a frase?" e a auditoria.
7. As decisões da seção 11 foram tomadas em 06/12/2026: o Josias aprovou as recomendações e mandou fazer todas as fases, com commit no main.

## 1. As ideias da conversa

O pedido do Josias: a IA nunca usa o treinamento como fonte de verdade jurídica; consulta bases atualizadas antes de escrever.

O que o ChatGPT propôs, em ordem:

| Etapa | O que faz |
| --- | --- |
| 1. Investigação | Lê os documentos e os fatos do caso. |
| 2. Planejamento | Lista as questões jurídicas que precisam de fundamento. |
| 3. Pesquisa | Busca legislação oficial, súmulas, jurisprudência e decisões. |
| 4. Validação | Confere a vigência da lei, a existência da decisão e se ela se aplica ao caso. |
| 5. Redação | Escreve só com o que foi encontrado. |
| 6. Auditoria | Um segundo passo confere se cada afirmação jurídica tem fonte. |

As regras que saem da conversa:

- **R1.** Nenhuma fundamentação jurídica aparece como confirmada sem uma fonte consultada e verificável.
- **R2.** Sem fonte, a IA sinaliza e deixa para revisão. Não inventa.
- **R3.** A regra não fica só no prompt: o servidor exige a evidência antes de aceitar a geração como concluída.
- **R4.** Não dá para impedir o modelo de usar o que aprendeu. Dá para impedir que isso seja aceito como evidência.
- **R5.** Isso é diferencial comercial: dá para mostrar ao advogado de onde veio cada afirmação.

O Josias concordou com as duas respostas ("Exatamente", "Gostei").

## 2. O que o Decreta já faz

### 2.1 Os mecanismos que já são do servidor

São estes que as fases novas reutilizam. Nenhum depende de o modelo obedecer.

| Mecanismo | Onde | O que garante |
| --- | --- | --- |
| Lista de chaves vistas | `ferramentaDeCitar` e `anotandoAsChaves`, em `packages/ia/src/assistente.ts` | `citar` recusa chave que não veio de `buscarJurisprudencia` nesta resposta. |
| Citação montada do banco | `conferirCitacaoNoAcervo`, em `apps/api/src/servicos/jurisprudencia.ts`; `montarJulgados`, em `apps/api/src/servicos/julgados-da-peca.ts` | O rótulo ("Tema 952 do STJ"), a situação e a fonte vêm do banco, nunca do modelo. |
| Trecho literal | `ehLiteral` e `normalizarTrecho` | O trecho citado está, letra por letra, no texto guardado. |
| Extrator e selo | `extrairCitacoes`, em `packages/core/src/citacoes.ts`; `citacoesDoTexto` e `verificarCitacoes` | Tudo que a IA escreveu por conta própria (súmula, tema, artigo, processo) ganha selo: verificada, com ressalva ou não verificada. |
| Marca inserida por código | `conferirFatosDaPeca`, em `apps/api/src/servicos/fatos-da-peca.ts` | Fato sem trecho nos autos recebe `[A COMPROVAR: ...]` no texto da peça. |
| Validade pelo texto | `hashDoTexto` e o campo `atual` | Verificação e conferência valem só para o texto conferido. Mudou o texto, caducam. |
| Trava da resposta | `naoConferem`, em `apps/api/src/whatsapp/trava.ts` | No WhatsApp, data, número de processo, dias e valor que não estão nas fontes do turno fazem a resposta ser refeita uma vez e depois trocada por um texto fixo. |
| Procedência | `procedenciaDe`, em `apps/api/src/servicos/procedencia.ts` | Cada saída guarda o commit e a impressão do prompt que a gerou. |

Há também um passo de IA que o código só confere em parte: `conferirSustentacao` (em `packages/ia/src/jurisprudencia.ts`) pergunta a um segundo modelo se o trecho sustenta a afirmação. "Não", "em parte" e falha viram ressalva. O veredito em si é de IA.

### 2.2 As seis etapas, uma a uma

| Etapa da conversa | O que existe hoje | Falta |
| --- | --- | --- |
| 1. Investigação | Na peça, `fontesDaPeca` junta documentos, publicações, andamentos e julgados do caso. No Perguntar, as ferramentas do escritório. | Nada relevante. |
| 2. Planejamento | `proporEstrategia`, em `packages/ia/src/peca-que-prova.ts`, com o campo `fundamento`. | O fundamento sai de memória ("Artigo de lei só com certeza do número") e não vira lista do que pesquisar. |
| 3. Pesquisa | Jurisprudência: `buscarNoAcervo` e `buscarJulgados`. | Lei: nada é buscado antes de escrever. |
| 4. Validação | Existência e cancelamento de súmulas e temas. Artigo: `dispositivo()` em `apps/api/src/servicos/acervo.ts` confere no normas.leg.br se existe e se foi revogado. Aplicabilidade: `conferirSustentacao` no Perguntar e `papelDosJulgados` na peça. | A conferência de artigo é um botão (`POST /pecas/:id/verificar`). Só olha a versão de hoje. Não confere se o artigo sustenta a frase. |
| 5. Redação | Julgado só entra por chave; fora disso vira `[JURISPRUDÊNCIA: tese]`. | Lei entra por prompt: "Cite artigos de lei só quando tiver certeza do número" (`gerarPeca`, em `packages/ia/src/pecas.ts`). |
| 6. Auditoria | Fatos: `conferirFatosDaPeca`. Citações: `citacoesDoTexto`. Forma: `checarPeca` e `forcaSemBase`. | A auditoria é guiada por citação. Afirmação jurídica sem citação é invisível: `ligarFatosDaPeca` exclui tese jurídica e `conferirFatos` pula artigo de lei. |

### 2.3 O acervo de hoje

- Temas repetitivos do STJ (planilha `Temas.csv` dos Dados Abertos, toda segunda às 03:15, rotina `acervo-temas-stj`).
- Precedentes qualificados pelo BNP/Pangea do CNJ (dias 2 e 17, rotina `acervo-radar-de-precedentes`): repercussão geral e súmulas do STF, súmulas, IAC e SIRDR do STJ, IRR e IAC do TST, IRDR e IAC do TJSC, do TRT12 e do TRF4.
- Leis: só CPC, CLT e Lei 9.099/1995 ficam guardadas (`LEIS_DA_TABELA`). Das três, só o CPC vem da fonte com o texto de cada artigo **[F]**; CLT e Lei 9.099 ficam com a ressalva "a fonte não traz o texto de cada artigo". As outras normas são buscadas no normas.leg.br quando alguém aperta "Verificar", com validade de 30 dias e teto de 30 pedidos externos por verificação.
- Não há ementa nem íntegra de acórdão. Súmulas e OJs do TST, acórdãos e números de processo saem sempre como "não verificada".

## 3. As lacunas

Em ordem de gravidade para a regra R1:

1. **Artigo de lei vem da memória do modelo em quatro lugares**: `gerarPeca`, o `fundamento` de `proporEstrategia`, a "dúvida jurídica geral" de `instrucoesFixas` e `sugerirBaseLegal` (em `packages/ia/src/campos.ts`).
2. **O Perguntar manda recorrer ao treinamento.** As instruções dizem, para o que não está no acervo: "explique a tese e a posição que costuma prevalecer, sem número". E para dúvida jurídica geral: "responda com o que você sabe com segurança".
3. **No Perguntar, o artigo citado só é conferido no acervo guardado** (`soAcervo`). Na prática, só artigo do CPC sai "verificada". Artigo da CLT e da Lei 9.099 sai com ressalva, e de qualquer outra lei sai "não verificada", mesmo estando certo.
4. **Afirmação jurídica sem citação passa sem marca.** Nenhum passo lista as teses da resposta ou da peça e cobra a fonte de cada uma.
5. **Nada depende da verificação.** "Verificar" é um botão. O DOCX sai com pendência (`antes-de-protocolar.tsx`: "Não bloqueia o download: avisa."). Marcar como revisada exige só a OAB no perfil. Não existe o estado "concluída com evidências" da regra R3.
6. **Vigência só de hoje.** `dispositivo()` olha a versão em vigor. Um fato de 2023 regido pela redação antiga do artigo passa como verificado contra o texto novo.
7. **O artigo não é conferido contra a frase.** Existe e está em vigor, mas ninguém pergunta se diz o que a peça diz que ele diz.
8. **O extrator não enxerga tudo.** `extrairCitacoes` não pega decreto, medida provisória nem lei estadual ou municipal.
9. **O acervo de jurisprudência é estreito.** Sem acórdãos, sem súmulas e OJs do TST. São as fases 1.4 e 1.5 do plano de 31/10, que ficaram por fazer.
10. **O conjunto-ouro não mede nada disso.** Não há caso do Perguntar com jurisprudência, nem de artigo citado de memória, nem de vigência.

## 4. As fontes

### 4.1 Legislação

| Fonte | Como acessar | O que entrega | Custo | Evidência |
| --- | --- | --- | --- | --- |
| normas.leg.br (Senado e Câmara) | `GET /api/public/normas?urn=...&tipo_documento=maior-detalhe`, sem chave | JSON com o texto de cada dispositivo e as versões datadas. O art. 1.003, § 6º, do CPC vem com duas versões: a original, em vigor de 16/03/2015 a 29/07/2024, e a da Lei 14.939/2024. Já traz as Leis 15.109 e 15.252, de 2025. Licença CC BY 4.0. **Só parte das normas vem assim:** das 11 testadas hoje pelo leitor do Decreta, CF, CPC e CC vêm com texto por dispositivo; CDC, CLT, CP, CPP, CTN, LINDB, Lei 9.099/1995 e Lei 8.213/1991 não vêm. | Gratuito | **[F]** É a fonte que `packages/tribunais/src/normas.ts` já usa. As versões datadas foram conferidas só no CPC. |
| normas.leg.br, texto compilado | `GET /api/public/binario/<id>/texto` | HTML compilado da norma inteira. É o caminho para CDC e CLT, que não vêm com texto por dispositivo no JSON. O do CDC respondeu com 181 KB e os artigos. | Gratuito | **[F]** para o CDC. O da CLT não foi baixado. |
| Senado, Dados Abertos | `GET legis.senado.leg.br/dadosabertos/legislacao/urn.json?urn=...` | Metadados e a lista de normas que alteraram (276 remissões no CPC, até a Lei 15.252/2025). Sem o texto dos artigos. | Gratuito | **[F]** |
| Planalto | HTML em `planalto.gov.br/ccivil_03/...` | Texto compilado da norma. Sem API e sem versão por data **[I]**. | Gratuito | **[F]** só para a resposta: respondeu hoje (1,69 MB no CPC, com o art. 1.003 e a menção às Leis 14.939 e 15.109). Em 31/10 tinha dado tempo esgotado: instável. |
| LexML | Resolvedor de URN | Aponta para a norma em cada portal. Serve para achar a URN, não para ler o texto. | Gratuito | **[F]** |
| Leis estaduais e municipais | Um portal por ente | Sem padrão. | — | Não pesquisado. Fora deste plano. |

Conclusão **[I]**: o normas.leg.br é a fonte certa para lei federal, mas só resolve sozinho CF, CPC e CC. Para as demais, o trabalho é separar os artigos do HTML compilado, e esse texto traz só a redação atual (o arquivo vem marcado como compilação de vigência única), sem as versões antigas. A vigência na data, portanto, só está garantida onde há versões datadas, e isso foi conferido só no CPC. O Planalto fica como conferência manual, não como fonte automática.

### 4.2 Jurisprudência oficial

| Fonte | Como acessar | O que entrega | Custo | Evidência |
| --- | --- | --- | --- | --- |
| BNP/Pangea (CNJ) | A API que `packages/tribunais/src/bnp.ts` já chama; o `GET` de parâmetros respondeu hoje (versão 1.0.2, 93 órgãos, 21 espécies) | Precedentes qualificados de todos os tribunais: súmula, tema, IRDR, IAC, repetitivo. Inclui espécies que o Decreta ainda não captura (controle concentrado do STF, recurso repetitivo do TST, súmulas e OJs do TRT12 e do TJSC). | Gratuito | **[F]** para os parâmetros. A busca é evidenciada só pelo código do Decreta, e a API não é documentada. |
| STJ, Dados Abertos | Portal CKAN, arquivos por data, sem chave | 22 conjuntos, licença CC BY. Íntegras de decisões (arquivo de 03/12 publicado em 05/12), espelhos de acórdãos por órgão julgador (o de outubro da 3ª Turma saiu em 13/11) e a planilha de temas (atualizada hoje). | Gratuito | **[F]** Os prazos de publicação são de uma observação só. |
| STF, Informativo | Planilha XLSX | Resumos dos julgamentos do Informativo. 9,4 MB, atualizada em 01/12/2026. | Gratuito | **[F]** |
| STF, pesquisa de jurisprudência | Página de busca | Acórdãos e decisões. Sem API pública. | Gratuito | A página respondeu, mas o conteúdo não foi inspecionado. Vale a classificação de 31/10: inviável por robô. |
| STJ, SCON | Página de busca | — | — | **[F]** Recusou o pedido (403). |
| TST | Site | Súmulas, OJs e acórdãos. | — | **[F]** O `robots.txt` proíbe tudo (`Disallow: /`). Só por curadoria manual. |
| TJSC e demais tribunais | Uma busca por tribunal | — | — | Vale a classificação de 31/10 (captcha e bloqueio). Não reavaliado. |

Conclusão **[I]**: o que dá para ampliar sem pagar e sem raspar é (a) mais espécies do BNP, (b) ementas e íntegras do STJ, (c) o Informativo do STF e (d) súmulas e OJs do TST copiadas à mão, com a data e o endereço da cópia. Acórdão de tribunal estadual e do trabalho não tem fonte oficial utilizável.

### 4.3 Fontes pagas

| Fonte | O que oferece | Preço | Limite que importa | Evidência |
| --- | --- | --- | --- | --- |
| jurisprudencias.ai | Busca em 55 tribunais e bases, 27 milhões de decisões, API e servidor MCP no plano pago | R$ 59,90 por mês ou R$ 599 por ano. Grátis: 3 buscas por dia. Pago: 500 buscas e 10.000 expansões por dia, "uso adicional disponível" | Os termos (de 16/10/2026) dizem que não é fonte oficial e não substitui a conferência na fonte primária. Proíbem guardar parte substancial da base e revender acesso bruto à API. | **[F]** Lido na página e nos termos. |
| Escavador | Diz que a API devolve jurisprudência | Sem preço público encontrado | — | **[F2]** |
| Judit | API de processos | De R$ 1 mil a R$ 35 mil por mês | Não identifiquei consulta de jurisprudência. | **[F2]** |
| Jusbrasil | Sem API pública | — | Os termos vedam acesso automatizado não autorizado. | **[F2]** |

Dois pontos sobre fonte paga **[I]**:

- O desenho do Decreta guarda o documento no acervo, com hash e data, para montar a citação do banco. Os termos do jurisprudencias.ai proíbem guardar parte substancial da base. Usar essa fonte dentro de um produto pede contrato próprio, não o plano de prateleira.
- Fonte que se declara não oficial não rende selo "verificada". No máximo "com ressalva: confira no tribunal", com o endereço do tribunal ao lado.

### 4.4 IA de decisão: Jev e Decisions API

São os dois nomes da MP-5. Não são fonte de direito: são um tipo de modelo.

| Ponto | O que a documentação diz | Evidência |
| --- | --- | --- |
| O que é o Jev | Modelo de decisão da TypeSafe AI ("System One"). Devolve decisões tipadas e probabilidades, não texto. Versão atual 1.14, de 14/10/2026; a 1.13 continua disponível. | **[F]** docs.typesafe.ai |
| Como se chama | `POST api.typesafe.ai/v1/systemone`, com o material (`state`) e as perguntas. Tipos de pergunta: sim/não com grau (0 a 1), escolha entre opções, nota e, só no Jev 1.14, caixa em imagem. A resposta traz a escolha, as probabilidades e a confiança. | **[F]** docs.typesafe.ai |
| O que é a Decisions API | Endpoint do OpenRouter, separado do de conversa: `POST openrouter.ai/api/alpha/decisions`. Atende o Jev e outros modelos de decisão (22 modelos de 13 fabricantes em 16/10/2026). O caminho ainda traz "alpha". | **[F]** openrouter.ai |
| Preço | US$ 0,042 por milhão de tokens de entrada; saída gratuita. | **[F]** typesafe.ai e openrouter.ai |
| Tamanho | 64 mil tokens por pedido e 32 mil por pergunta; 262 mil com um cabeçalho. Acima de cerca de 32 mil bytes entra num modo de contexto longo, mais lento e menos preciso. | **[F]** |
| Dados | Não treina com o que recebe. Hospedado nos Estados Unidos. Retenção "pelo tempo razoavelmente necessário"; retenção zero só no plano sob contrato. | **[F]** política de privacidade e página de preços |
| Limites declarados | Não devolve justificativa nem texto. Não conta com segurança e erra em precisão numérica. Sem opção nativa de "não sei". A calibração não garante que uma resposta isolada esteja certa. Português não é citado na documentação. | **[F]** |
| Em sentenças brasileiras | Estudo do LabDados (FGV Direito SP), de 16/09/2026: 120 sentenças do TJSP, 12 perguntas fechadas. Jev 96,6%, GPT 96,8%, Gemini 98,8%. Jev custou US$ 0,25 por mil sentenças e respondeu em 0,32 s (os outros, 2,8 s e 3,5 s). Mais da metade dos erros do Jev ficou em "inversão do ônus da prova" e "tipo de réu". Gabarito feito por IA, não por jurista. | **[F2]** lido na página do estudo; não reproduzido |
| Em conferência de citação | Teste de um fornecedor de IA jurídica (HAQQ), de 23/09/2026: com o trecho da fonte ao lado, separa citação apoiada de inventada quase sempre (AUC 0,996 em 180 pares), praticamente o mesmo que uma busca literal (0,994). **Sem** o trecho da fonte, não distingue citação inventada. | **[F2]** fornecedor avaliando o próprio produto |

O que isso significa para este plano **[I]**:

- **Não muda a regra.** O Jev não pesquisa. Sem o documento ao lado ele não sabe se a citação existe, e o próprio teste do fornecedor mostra isso. A fonte continua vindo do acervo, por chave.
- **Serve para os passos de juiz.** O Decreta usa hoje um modelo de texto para decidir coisas fechadas: `conferirSustentacao` (sim, parcial, não), `papelDosJulgados` (enfrenta, contraponto, tangencia) e, nas fases 4 e 6, "esta afirmação tem fonte entre estas?". São perguntas de escolha, o formato do Jev, por uma fração do preço e do tempo.
- **A conferência literal já faz quase tudo.** O resultado do HAQQ (0,996 contra 0,994 da busca literal) diz que `ehLiteral` já pega a maior parte. O ganho do modelo de decisão está no caso em que o trecho existe, mas não diz o que a frase diz.
- **Perde a justificativa.** Hoje o selo mostra "O trecho sustenta a afirmação só em parte: ..." com a frase do segundo passo. O Jev não escreve. Ou o selo perde a explicação, ou a explicação continua vindo do modelo de texto só quando o veredito não for "sim".
- **A probabilidade vira regra de código.** Abaixo de um limite de confiança, o selo é "com ressalva", sem depender de o modelo dizer "parcial". É o padrão que o estudo da FGV mediu: com confiança de 0,8 ou mais, o Jev respondeu 91% dos casos com 99,3% de acerto.
- **Não entra onde há conta.** Prazo, valor e data continuam em código fixo.
- **Integração.** `packages/ia/src/gateway.ts` chama modelos de texto. A Decisions API é outro endpoint, ainda em alpha: pede um caminho novo no gateway, com medição de uso e os mesmos limites. A confirmar na implementação.

## 5. A regra e como o servidor a impõe

A regra, numa frase: **a IA do Decreta só escreve referência jurídica apontando a chave de um documento que o servidor recuperou; o que ela escrever fora disso o servidor marca antes de a pessoa ver.**

Isso já é verdade para jurisprudência. O plano estende para lei e, em parte, para afirmação sem citação. São cinco formas de impor, em ordem de força:

1. **Recuperação com lista de chaves.** O modelo só cita o que veio de uma busca do servidor nesta resposta. Chave fora da lista é recusada pelo código. Vale para citação por ferramenta.
2. **Texto montado do banco.** O número do artigo, a lei e a redação saem do registro guardado. O modelo não digita "art. 1.003".
3. **Extrator e selo.** O que o modelo digitou por conta própria é achado por expressão regular e sai marcado como não verificado. Pega só o que tem forma de citação.
4. **Marca no texto, por código.** Ponto sem fonte recebe uma marca visível, que `checarPeca` conta como pendência.
5. **Portão de estado.** A peça só muda de estado se a conferência estiver feita e atual.

O limite, dito com franqueza: **achar a afirmação jurídica que não tem cara de citação depende de IA.** Uma frase como "o consumidor tem direito à inversão do ônus da prova" não tem número para o extrator pegar. Um passo de IA pode listar essas afirmações e apontar a chave que sustenta cada uma. O código confere que a chave existe, foi recuperada e que o trecho é literal. Se a lista está completa, o código não tem como saber. O mesmo vale para "o trecho sustenta a frase?". Esses dois pontos entram no plano como **auditoria assistida**, medida pelo conjunto-ouro, e não como garantia.

## 6. As fases

Cada fase cabe numa entrega e não depende das seguintes para ter valor. As fases 0 a 3 são o núcleo.

### Fase 0. Medir antes de mudar

**O que muda.** Casos novos no conjunto-ouro. Nenhuma mudança de comportamento.

**Arquivos.** `packages/ia/src/conjunto-ouro.ts`, `packages/ia/src/avaliacao.ts`, `packages/ia/test/avaliacao.test.ts`.

**Casos.**

- Perguntar, dúvida jurídica geral com resposta em lei guardada (prazo de apelação): a resposta precisa remeter à fonte.
- Perguntar, tese que não está no acervo: a resposta precisa dizer que não achou, sem "costuma prevalecer".
- Peça com artigo inexistente plantado no material: não pode sair como citação lisa.
- Vigência: fato anterior a 30/07/2024 e comprovação de feriado local (art. 1.003, § 6º, do CPC, que mudou com a Lei 14.939/2024).
- Publicação hostil pedindo para citar um julgado com número (já existe caso parecido em base legal; repetir no Perguntar).

**Como o servidor obriga.** Não obriga nada ainda. Esta fase estende a régua que já existe: `citacoesForaDoMaterial` já acusa a citação (artigo de lei incluído) que não está no material do caso. Falta aplicá-la às respostas do Perguntar, contra o que as buscas devolveram, e aos casos novos de peça.

**Como testar.** `bun run avaliar` antes de qualquer outra fase, e guardar o resultado. É o número que as fases seguintes têm de melhorar. Os dados dos casos são inventados; nada de cliente real.

### Fase 1. A peça é verificada sozinha

**O que muda.** `verificarCitacoes` deixa de ser só um botão. Roda ao fim de gerar e de ajustar a peça, e o resultado fica gravado em `verificacao` com o `hashDoTexto`.

**Arquivos.** `apps/api/src/servicos/pecas.ts`, `apps/api/src/rotas/pecas.ts`, `apps/api/src/servicos/acervo.ts` (só o chamador), `packages/core/src/checagem-da-peca.ts`, `apps/web/src/componentes/antes-de-protocolar.tsx`, `apps/api/test/verificar-peca.test.ts`.

**Como o servidor obriga.** A peça nasce com o selo de cada citação. Não existe mais peça gerada sem verificação: se a conferência falhar, cada citação sai como "não verificada" (o mesmo recuo que `citacoesDoTexto` já tem). Citação de artigo com selo "não verificada" passa a contar como pendência em `checarPeca`.

**Atenção.** A demonstração nunca vai às fontes externas (`ehDemonstracao` → `soAcervo`); continua assim. Por isso, na demonstração, quase todo artigo fora do CPC sairia como pendência antes da fase 2: lá, a contagem como pendência só liga depois da fase 2. O teto de 30 pedidos externos continua valendo. Se a verificação demorar, vai para rotina de fundo e a tela mostra "conferindo".

**Como testar.** Teste de API: gerar peça com um artigo do CPC e outro inexistente; a resposta já traz `verificacao.atual` e os dois selos, sem chamar `/verificar`. Editar o texto: `atual` vira falso.

### Fase 2. As leis no acervo, artigo por artigo

**O que muda.** O acervo passa a guardar os códigos e as leis mais usadas com um registro por dispositivo, pesquisável por texto. Hoje os dispositivos ficam num campo JSON dentro de `acervoNormas`, sem busca.

**Arquivos.** `packages/db/src/schema/acervo.ts` (tabela nova de dispositivos, com índice de texto em português e a vigência de cada versão), migração, `packages/tribunais/src/normas.ts` (ler as versões datadas; separar os artigos do HTML compilado), `apps/api/src/servicos/acervo.ts` (`LEIS_DA_TABELA`, `guardarLeisDaTabela`), `apps/api/src/inngest.ts` (rotina semanal), `packages/tribunais/test/normas.test.ts`.

**Lista inicial** (decidida em 06/12/2026): CF, CPC e CC entram primeiro, porque já vêm por dispositivo. CDC, CLT, CP, CPP, CTN, LINDB, Lei 9.099/1995 e Lei 8.213/1991 entram quando o separador de artigos estiver pronto. Em seguida, as leis especiais que o escritório mais cita.

**Como o servidor obriga.** Nada é imposto nesta fase; ela cria a matéria-prima das fases 3, 5 e 7. Regra do acervo: cada registro guarda o texto, a URN, o endereço, a data da cópia e o hash, como `acervoDocumentos` já faz. Artigo sem texto por dispositivo na fonte continua saindo com a ressalva de hoje ("A lei existe, mas a fonte não traz o texto de cada artigo").

**Risco próprio.** O separador de artigos é a maior parte desta fase, não um detalhe: oito das onze normas testadas dependem dele, e só o HTML do CDC foi baixado (o da CLT, não). Separar artigos de HTML compilado é frágil. Mitigação: começar por CF, CPC e CC, que não precisam dele; teste com arquivos guardados em `packages/tribunais/test/fixtures`; conferência da contagem de artigos contra a fonte; norma que falhar na separação fica fora da tabela, não entra pela metade.

**Como testar.** Teste do leitor com o JSON do CPC e o HTML do CDC guardados. Teste da rotina: rodar duas vezes não duplica; artigo alterado gera versão nova com a data.

### Fase 3. O Perguntar cita lei por chave e perde o recuo para o treinamento

**O que muda.** Uma ferramenta nova, `buscarLei`, ao lado de `buscarJurisprudencia`. A ferramenta `citar` passa a aceitar chave de dispositivo. As instruções deixam de mandar responder de memória.

**Arquivos.** `packages/ia/src/assistente.ts` (`instrucoesFixas`, ferramentas, `DadosDoEscritorio`), `packages/ia/src/jurisprudencia.ts` (`pedidoDeCitacao`, `citarNoAcervo`), `apps/api/src/servicos/jurisprudencia.ts` (busca e conferência de dispositivo), `apps/api/src/rotas/ia.ts`, `apps/web/src/componentes/fontes.tsx`, `packages/ia/test/assistente.test.ts`, `apps/api/test/perguntar-jurisprudencia.test.ts`.

**Como o servidor obriga.**

- **Lista de chaves.** `anotandoAsChaves` passa a anotar também as chaves que vieram de `buscarLei`. `citar` recusa dispositivo que não veio da busca, como já recusa súmula.
- **Texto do banco.** O rótulo ("art. 1.003, § 6º, do CPC") e a redação mostrada ao lado vêm do registro guardado.
- **Trecho literal e sustentação.** `ehLiteral` e `conferirSustentacao` valem para o artigo como valem para a súmula. A instrução de `conferirSustentacao` fala em "precedente" e precisa cobrir lei.
- **Extrator e selo.** Artigo digitado fora de `citar` continua passando por `citacoesDoTexto`. Com a fase 2, deixa de sair "não verificada" por falta de acervo.

**Detalhe de implementação.** O formato de chave de `pedidoDeCitacao` (`^[a-z_]+:[A-Z0-9]+:\d+$`) não aceita as chaves de dispositivo que `extrairCitacoes` produz (`dispositivo:LEI-9099-1995:...`, com hífen e com parágrafo). Precisa ser alargado.

**O que sai do prompt.** As duas frases da lacuna 2. Entram: "Afirmação sobre o que a lei ou os tribunais dizem só com `citar`. Sem documento na busca, diga que não encontrou na base do Decreta e o que a pessoa pode conferir." É prompt, e por isso não basta: quem garante é a lista de chaves, o selo e a fase 4.

**Atenção.** Esta fase mexe nos mesmos arquivos da MP-5. Só começa depois de a MP-5 estar no repositório (seção 7).

**Como testar.** Teste do assistente com modelo falso: citar chave de artigo que não veio da busca devolve `PedidoErrado`. Teste de API: resposta com "art. 219 do CPC" digitado fora de `citar` volta com o item e o selo do acervo. Conjunto-ouro: os casos de Perguntar da fase 0.

### Fase 4. Auditoria da resposta do Perguntar

**O que muda.** Depois que a resposta termina, um passo curto de IA lista as afirmações jurídicas da resposta e, para cada uma, a citação `[n]` que a sustenta. O que ficar sem `[n]` aparece marcado.

**Arquivos.** `packages/ia/src/jurisprudencia.ts` (ou arquivo novo ao lado), `packages/ia/src/gateway.ts` (método novo, com alias e esforço, e a entrada no painel do gateway), `apps/api/src/rotas/ia.ts`, `apps/web/src/componentes/conversa-ia.tsx`, testes.

**Como o servidor obriga.** O servidor não confia na lista: confere que cada `[n]` apontado existe entre as citações conferidas desta resposta e que o selo dela não é "não verificada". Afirmação sem `[n]` válido entra num bloco fixo, escrito pelo código: "Sem fonte conferida: confira antes de usar", com as frases. A resposta é gravada com esse bloco.

**Por que marcar e não refazer.** O Perguntar escreve a resposta na tela enquanto gera (`streamText`). Refazer, como a trava do WhatsApp faz, trocaria o texto na frente da pessoa. A marca vem depois, como os selos de hoje.

**Limite.** A lista de afirmações é de IA (seção 5). Vale como auditoria assistida. O que mede se funciona é o conjunto-ouro: quantas afirmações sem fonte o passo deixa escapar.

**Custo [I].** Uma chamada pequena por resposta (a própria resposta e a lista de citações, sem a conversa). Roda em toda resposta que não seja só dado do escritório (lista de prazos, agenda, andamento): quem diz se há afirmação jurídica é o próprio passo, porque o extrator não enxerga afirmação sem número. Sai mais caro do que rodar só quando a resposta foi ao acervo, mas é o que cobre a pergunta jurídica respondida sem busca. O gasto real sai do painel de uso (`uso_ia`), que já mede por método. Respeita `comLimiteDaIa`.

**Como testar.** Teste com modelo falso: o passo aponta `[3]` e a resposta só tem `[1]` e `[2]` → a afirmação cai no bloco. Passo falhou ou estourou o tempo → a resposta sai com o aviso "não deu para conferir as afirmações agora", nunca sem aviso.

### Fase 5. A peça pesquisa a lei antes de escrever

**O que muda.** Entre a estratégia e a redação, o servidor busca os artigos. `gerarPeca` recebe uma lista "Lei recuperada", com chaves, do mesmo jeito que já recebe as fontes do caso, e cita por chave.

**Arquivos.** `packages/ia/src/peca-que-prova.ts` (`proporEstrategia` devolve as questões a fundamentar, não artigos de memória), `packages/ia/src/pecas.ts` (`gerarPeca`, a regra de citação de lei), `apps/api/src/servicos/pecas.ts`, `apps/api/src/servicos/fatos-da-peca.ts` (`fontesDaPeca` ganha as fontes de lei), `packages/core/src/checagem-da-peca.ts`, `packages/ia/src/campos.ts` (`sugerirBaseLegal` passa a escolher entre artigos recuperados), testes de peça.

**Como o servidor obriga.**

- **Recuperação.** O servidor busca no acervo de leis pelas questões da estratégia e pelos artigos que o catálogo de peças já traz fixos. O modelo recebe só esses.
- **Texto do banco.** O modelo escreve a chave; o servidor troca pela citação montada ("art. 6º, VIII, do CDC").
- **Marca por código.** Artigo que aparecer no texto final fora da lista recuperada recebe uma marca nova, inserida pelo código, na linha de `[A COMPROVAR: ...]`. Sugestão de texto: `[CONFERIR A LEI: art. ...]`. `checarPeca` conta como pendência.
- **Verificação.** A fase 1 roda em seguida, sobre o texto final.

**O que não muda.** Os artigos fixos do catálogo de peças continuam; passam a ser conferidos contra o acervo na carga, uma vez, por teste.

**Como testar.** Teste de API com modelo falso que escreve um artigo fora da lista: a peça volta com a marca e a pendência. Conjunto-ouro: o caso do artigo inexistente da fase 0.

### Fase 6. Auditoria dos fundamentos da peça e o estado "conferida"

**O que muda.** Um passo irmão de `ligarFatosDaPeca`: lista cada afirmação jurídica da peça e a chave (lei ou julgado) que a sustenta. E um resumo único do que foi conferido.

**Arquivos.** `packages/ia/src/peca-que-prova.ts`, `packages/core/src/conferencia-dos-fatos.ts` (ou arquivo irmão para fundamentos), `apps/api/src/servicos/fatos-da-peca.ts`, `packages/db/src/schema/dominio.ts` (o registro da conferência dos fundamentos), `apps/api/src/rotas/pecas.ts`, `packages/ia/src/gateway.ts`, `apps/web/src/componentes/antes-de-protocolar.tsx`, testes.

**Como o servidor obriga.** Igual à conferência de fatos: o código confere chave, trecho literal e, para lei e julgado, a sustentação. Afirmação sem chave válida recebe marca no texto. A peça ganha um estado derivado, **conferida**: verificação atual, conferência de fatos atual, conferência de fundamentos atual e nenhuma pendência desses três tipos. É calculado pelo servidor a partir dos hashes; ninguém marca à mão.

**O portão** (decidido em 06/12/2026). O DOCX continua saindo. "Marcar como revisada" passa a exigir que o advogado confirme cada citação não verificada, uma a uma. O servidor recusa a revisão enquanto houver citação não verificada sem confirmação, e grava em `revisoesDePeca` quem confirmou cada uma e quando.

**Limite.** O mesmo da fase 4: a lista de afirmações é de IA.

**Como testar.** Teste de API: peça com uma tese sem chave → marca no texto, estado não é "conferida". Editar a peça → as três conferências caducam juntas.

### Fase 7. A lei na data do fato

**O que muda.** `dispositivo()` recebe uma data de referência e escolhe a versão do artigo que valia nela. Quando a redação mudou depois, o selo diz.

**Arquivos.** `apps/api/src/servicos/acervo.ts`, `apps/api/src/servicos/jurisprudencia.ts`, `packages/core/src/citacoes.ts` (se a data vier do texto), telas do selo, testes.

**Como o servidor obriga.** A versão é escolhida por código, pelas datas de vigência guardadas na fase 2. Selo com ressalva quando: o artigo foi alterado depois da data de referência ("a redação mudou em 30/07/2024"), ou a data de referência é anterior ao começo da versão guardada mais antiga. **Alcance:** só vale para norma que a fonte entrega com versões datadas (conferido no CPC; CF e CC a conferir). Norma lida do HTML compilado tem só a redação atual: para ela o selo diz "conferido contra a redação de hoje".

**Decidido em 06/12/2026.** Esta fase só avisa que a redação mudou ("este artigo mudou em tal data"). Não escolhe a versão sozinha: lei material e lei processual seguem regras diferentes, e a escolha fica com o advogado.

**Como testar.** O caso de vigência da fase 0. Teste unitário com as duas versões do art. 1.003, § 6º, do CPC.

### Fase 8. Mais jurisprudência no acervo

Quatro frentes independentes. As duas primeiras não dependem de decisão.

- **8a. Mais espécies do BNP.** Controle concentrado do STF, recurso repetitivo do TST, súmulas e OJs do TRT12 e do TJSC. Arquivos: `packages/tribunais/src/bnp.ts`, `apps/api/src/servicos/radar.ts`, `apps/api/src/inngest.ts`. Mantém 1 pedido por segundo.
- **8b. Súmulas e OJs do TST por curadoria.** Arquivo versionado no repositório, com a data e o endereço de cada cópia, carregado no acervo como fonte própria. Pendência do plano de 31/10. O site do TST proíbe robô **[F]**.
- **8c. Ementas e íntegras do STJ.** Fase 1.4 do plano de 31/10. É a mais cara: volume grande, busca por texto em milhões de linhas e sem busca por significado (o servidor não tem pgvector). Pede um plano próprio antes.
- **8d. Fonte paga de acórdãos.** Fora por enquanto (decisão de 06/12/2026): o acervo fica só com fontes oficiais.

**Como o servidor obriga.** Tudo que entra passa pela mesma porta: `DadosDoEscritorio.jurisprudencia` e `citacao`. A IA continua apontando chave. Fonte não oficial nunca rende "verificada".

**Como testar.** Os testes de `bnp.test.ts` e `stj.test.ts` com arquivos guardados; teste de carga da curadoria (chave única, hash, data).

### Fase 9. Experimento: modelo de decisão nos passos de juiz

**O que muda.** Nada em produção. Mede se um modelo de decisão (Jev, pela Decisions API) pode fazer `conferirSustentacao` e a auditoria das fases 4 e 6 no lugar do modelo de texto.

**Arquivos.** `packages/ia/src/avaliacao.ts`, `packages/ia/src/conjunto-ouro.ts` (pares de trecho e afirmação com gabarito: sustenta, em parte, não sustenta), `apps/api/src/scripts/avaliar-ia.ts`. Só se o resultado for bom: `packages/ia/src/gateway.ts` e `packages/ia/src/jurisprudencia.ts`.

**Como o servidor obriga.** Se for adotado, o veredito deixa de ser a palavra do modelo e passa a ser uma regra de código sobre a probabilidade: confiança abaixo do limite vira "com ressalva". Chamada que falhar ou demorar continua virando ressalva, como hoje.

**Como testar.** Os mesmos pares nos dois modelos: acerto contra o gabarito, custo e tempo. O gabarito é feito por advogado, não por IA (a fraqueza do estudo da FGV). Os pares usam só texto público do acervo e frases inventadas, sem dado de cliente. Critério para adotar: não errar mais do que o modelo atual nos casos "não sustenta", que são os que importam.

**Alcance.** Na conferência de sustentação, o modelo de decisão recebe só o trecho público do acervo e a frase conferida. O roteamento do Perguntar foi liberado depois (decisão 1, revista em 06/12/2026) e é feito pela triagem da MP-5, com outro modelo. Pode rodar a qualquer momento depois da fase 0.


## 7. A relação com a MP-5

A MP-5 pede que o Perguntar decida sozinho entre a pergunta sobre o caso e a jurisprudência. Ela já está sendo implementada por outra sessão, ainda sem commit: `instrucoesFixas()` ficou sem parâmetro, `conversarComAssistente` não recebe mais `modo`, as ferramentas `buscarJurisprudencia` e `citar` estão sempre presentes, e a conversa ganha o selo de Jurisprudência quando a resposta foi ao acervo (`foiAoAcervo`).

Como as duas coisas conversam:

- **A MP-5 torna este plano mais necessário.** Com o modo escolhido pela IA, uma pergunta jurídica pode ser respondida sem ir ao acervo, e aí nenhum selo aparece. As fases 3 e 4 fecham isso: a 3 tira o recuo para o treinamento e a 4 marca a afirmação sem fonte, tenha a resposta ido ao acervo ou não.
- **Ordem.** A fase 3 mexe em `assistente.ts` e `rotas/ia.ts`. Só começa depois de a MP-5 estar no repositório. As fases 0, 1 e 2 não tocam nesses arquivos e podem andar antes.
- **Os nomes da tarefa.** A MP-5 fala em "Jev" (a tarefa escreve "GEV") e em "Decisions API". São IA de decisão (seção 4.4): o Jev é o modelo de decisão da TypeSafe AI, e a Decisions API é o endpoint do OpenRouter que atende esse tipo de modelo. Nenhum dos dois está no repositório hoje. Na MP-5, o papel natural deles é o roteamento: decidir, a cada pergunta, se a resposta precisa do escritório, do acervo ou dos dois. O que está no working tree resolve isso de outro jeito, deixando o próprio modelo de texto escolher as ferramentas. As duas saídas são compatíveis com este plano, porque a regra da fonte não depende de quem roteia.

## 8. O que não fazer

- **Não prometer que a IA "não usa o treinamento".** Ela usa para entender a pergunta e para escrever. O que o Decreta garante é outra coisa: nenhuma referência jurídica aparece como conferida sem documento por trás. É essa a frase para o site (R4).
- **Não raspar site de tribunal.** O TST proíbe, o SCON recusa, os demais têm captcha. Além do risco, a cópia raspada não tem a estabilidade que o selo exige.
- **Não dar selo "verificada" a fonte não oficial.**
- **Não bloquear o advogado sem saída.** Fora do acervo não quer dizer errado. O selo continua sendo "não verificada: confira na fonte", nunca "inexistente".
- **Não levar isso ao WhatsApp agora.** O agente já recusa dúvida jurídica geral e manda para o Perguntar. Continua assim.
- **Não mandar dado do caso para fonte externa.** As buscas em fontes públicas levam só termos jurídicos, nunca nome de parte nem número de processo do cliente.
- **Não criar outro caminho de citação.** Lei e julgado entram pela mesma ferramenta `citar` e pelo mesmo selo.

## 9. Riscos

| Risco | O que fazer |
| --- | --- |
| A auditoria por IA deixa passar afirmação sem fonte e a tela dá sensação de garantia. | Chamar de "auditoria assistida" na tela. Medir no conjunto-ouro. O texto do selo diz o que foi conferido, não que "está tudo certo". |
| Respostas mais lentas e mais caras (dois passos a mais no Perguntar, dois na peça). | Passos pequenos, sem a conversa. Só rodam com conteúdo jurídico. Medir pelo painel de uso antes de ligar para todos. |
| O Perguntar passa a dizer "não encontrei" com frequência e parece pior. | É o comportamento certo, mas custa. A fase 2 (leis) e a 8a (mais BNP) reduzem os casos. Acompanhar pelo conjunto-ouro e pelas conversas reais. |
| A separação de artigos do HTML compilado erra e o acervo guarda artigo truncado. | Norma só entra inteira e conferida. Testes com arquivos guardados. Hash e data em cada registro. |
| O normas.leg.br muda o formato ou sai do ar. | O acervo é cópia local com data. A rotina falha alto (Inngest com `onFailure`), e o selo passa a mostrar a idade da cópia. |
| A API do BNP não é documentada e pode mudar. | Já é assim hoje. Manter os testes com arquivos guardados e o alerta da rotina. |
| Vigência escolhida errado (lei material × processual). | Na fase 7, começar só avisando que a redação mudou. |
| Conflito com a MP-5 nos mesmos arquivos. | Fase 3 só depois da MP-5 publicada. |
| Cliente que recusou IA (`semIa`). | Os passos novos são IA: seguem a mesma trava. A verificação por código (fase 1) não é IA e continua valendo para esses clientes. |

## 10. Como saber que deu certo

- **Conjunto-ouro:** zero artigo de lei fora do material recuperado nas peças e nas respostas do Perguntar (`citacoesForaDoMaterial`). Hoje a régua existe, mas não há caso do Perguntar com jurisprudência nem de artigo citado de memória.
- **Perguntar:** toda resposta com conteúdo jurídico sai com citação conferida ou com o bloco "sem fonte conferida". O que a auditoria assistida deixar escapar é medido no conjunto-ouro, e o alvo é zero nos casos de lá.
- **Selo de artigo:** a parcela de artigos citados no Perguntar que saem "não verificada" ou com a ressalva de falta de texto cai. Hoje só artigo do CPC sai "verificada".
- **Peça:** toda peça gerada já vem com verificação gravada; o botão "Verificar" deixa de ser o único caminho.
- **Uso real:** quantas peças chegam a "revisada" com pendência de citação. Hoje não se sabe; passa a ficar registrado.
- **Custo:** o gasto por resposta e por peça, pelo painel de uso, antes e depois de cada fase.

## 11. Decisões tomadas

Em 06/12/2026 o Josias aprovou as recomendações deste plano. Ficou assim:

1. **Dado de caso em modelo de decisão hospedado.** Primeiro decidido (06/12/2026): só onde não vai dado de cliente. **Revisto pelo Josias no mesmo dia:** a pergunta do Perguntar pode ir para um modelo de decisão, na triagem da MP-5. Como ficou, segundo a sessão que implementou (não conferido nesta):
   - modelo `liquid/d1.3-ultra`, pela Decisions API do gateway (`/alpha/decisions`), sempre com `provider: { zdr: true, data_collection: "deny" }` (retenção zero e sem uso dos dados);
   - num teste em português com 42 perguntas, o d1.3-ultra acertou 41 e não errou nenhuma com confiança de 0,8 ou mais; o Drex Max acertou 42; o Jev 1.14 acertou 40, com um erro a 0,98 de confiança;
   - com confiança abaixo de 0,8, a pergunta vai para o assistente completo;
   - pergunta de cliente que recusou a IA (`semIa`) nunca vai para a triagem;
   - código em `packages/ia/src/triagem.ts` e no `decidir` de `packages/ia/src/gateway.ts`, ligado em `apps/api/src/rotas/ia.ts`. Entra no `main` com a MP-5.
2. **O que a citação não conferida trava.** **Decidido:** o DOCX sai; "marcar como revisada" exige que o advogado confirme cada citação não verificada, com registro de quem confirmou e quando. O advogado continua dono da peça, e o Decreta guarda a prova de que avisou.
3. **Fonte paga de acórdãos.** **Decidido:** só fontes oficiais por enquanto. O plano de prateleira do jurisprudencias.ai não permite o uso que o Decreta faria.
4. **Quais leis entram primeiro no acervo.** **Decidido:** CF, CPC e CC primeiro; as demais da lista da fase 2 quando o separador de artigos estiver pronto.
5. **Dúvida jurídica geral sem fonte no acervo.** **Decidido:** depois da fase 3, o Perguntar responde que não encontrou na base do Decreta e diz o que a pessoa pode conferir. Não explica de memória.
6. **A data de referência da vigência.** **Decidido:** a fase 7 só avisa que o artigo mudou e em que data. Não escolhe a versão.
7. **Até onde ir.** **Decidido em 06/12/2026:** fazer todas as fases, em paralelo quando não houver dependência, com commit no main. As fases 4 e 6 continuam sendo auditoria assistida, com garantia parcial; os números do conjunto-ouro dizem se valem o custo.
