/**
 * O servidor gratuito dorme sem uso. Ao acordar, o banco leva alguns segundos
 * para ser conferido; esta página espera e se recarrega sozinha.
 */
export const STARTING_PAGE = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="4">
<title>SEMUS - Abrindo o sistema</title>
<meta property="og:title" content="SEMUS VARGINHA / INSTRUMENTOS DE GESTÃO">
<meta property="og:description" content="Sistema de coleta de resultados por período - RDQAs e RAG">
<style>
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f1f5f5;color:#1f2937;font-family:system-ui,sans-serif}
main{max-width:26rem;padding:2rem;text-align:center}
h1{color:#004552;font-size:1.5rem}
p{line-height:1.5}
</style>
</head>
<body><main>
<h1>Abrindo o sistema da SEMUS…</h1>
<p>O site estava em repouso e leva até um minuto para abrir. Não é preciso fazer nada: esta página abre o sistema sozinha.</p>
</main></body>
</html>`;
