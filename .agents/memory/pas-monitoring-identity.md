---
name: Identidade das linhas PAS
description: Regra de negócio para identificação e apresentação das linhas de monitoramento da PAS.
---

Use a combinação de ação e indicador como a identidade de uma linha de monitoramento da PAS. Os códigos do PMS são apenas referência técnica do arquivo-fonte: não devem ser exibidos como identificador da linha, nem usados sozinhos para preservar ou reatribuir resultados durante uma importação.

**Why:** A numeração do PMS não é uma sequência confiável e a mesma meta pode abranger várias ações e indicadores independentes.

**How to apply:** Ao importar ou atualizar as PAS, mantenha uma linha por ação e indicador, repita a descrição da meta quando necessário e arquive registros sem correspondência inequívoca em vez de associá-los por código.