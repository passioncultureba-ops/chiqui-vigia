# chiqui-vigia

Vigía de Chiqui Tapia (Passion Culture BA). Mira las fuentes del fútbol argentino y despierta a Chiqui cuando hay algo nuevo.
Acá no hay claves ni datos privados: las claves están en los secretos de GitHub y de Vercel.

- `promiedos/`: lector de Promiedos en Vercel (proyecto «chiqui-promiedos», región San Pablo, para que las horas salgan en hora argentina).
- `vigia.mjs`: el vigía. Cada 10 minutos lee las fuentes y junta solo lo nuevo. Los títulos de los medios y las noticias pasan por un filtro (Claude Haiku) con las reglas de `reglas_filtro.txt`.
- `clubes.json`: los clubes de las cuatro categorías (temporada 2026), con apodos y si son de Buenos Aires.
- `estado.json`: la memoria del vigía (qué ya vio). `cola.json`: lo nuevo que encontró, para Chiqui.
