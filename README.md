# CatTrainer · web del cliente

Web sencilla para que los clientes de un entrenador registren su día: comidas por Desayuno / Comida / Merienda / Cena, búsqueda de alimentos con marca y kcal, y código de barras (con la cámara en Chrome o escrito a mano).

Guarda todos los datos en un servidor [wger](https://github.com/wger-project/wger) a través de su API REST. Fork del servidor: https://github.com/SleepyCat93/wger.

## Licencia

AGPL-3.0-or-later (ver `LICENSE`). El pie de la web enlaza a este código y al del servidor: **no quites esos enlaces**, la AGPL obliga a ofrecer el código a quien usa el servicio.

Datos: alimentos de Open Food Facts (ODbL) y ejercicios de wger (CC-BY-SA 4.0), con su autor y licencia.

**Este repo es público: nunca subas secretos** (`.env`, claves, contraseñas, API keys).

## Desarrollo

```bash
cp .env.example .env      # WGER_URL = dirección de tu wger
npm install
npm run dev               # http://localhost:5173, con /api y /allauth hacia wger
npm test                  # vitest
npm run e2e               # Playwright: la app compilada en Chrome (móvil y escritorio), con un wger simulado
npm run build             # comprueba tipos y genera dist/
```

## Despliegue (junto a wger)

La imagen sirve la web y reenvía `/api`, `/allauth` y `/media` a wger, así que web y API comparten origen (sin CORS).

```bash
docker build --build-arg GIT_COMMIT=$(git rev-parse HEAD) -t gt-web .
docker run -d --name gt-web --restart unless-stopped \
  -p 127.0.0.1:3205:80 \
  -e WGER_UPSTREAM=http://host.docker.internal:3204 \
  --add-host host.docker.internal:host-gateway gt-web
```

- `GIT_COMMIT` hace que «Código fuente» enlace el commit exacto que corre (AGPL §13); sin él enlaza el repositorio. Despliega solo commits que ya estén en GitHub. El enlace del servidor sale de `/api/v2/source/` del fork de wger (build arg `SOURCE_COMMIT`).
- Textos legales y acuerdo de encargado: `src/legal/`. `TERMS_VERSION` debe coincidir con `CONSENT_VERSION` del servidor y `AGREEMENT_VERSION` con `PROCESSOR_AGREEMENT_VERSION`; cambiar un texto de fondo es subir su versión, y el servidor lo vuelve a pedir.

## Estado

- Hecho: login (JWT de wger), Diario de hoy (anillo de kcal frente al objetivo, barras de macros, macros por comida, calendario del mes con los días registrados), añadir alimento (búsqueda, código de barras, porciones), quitar con «Deshacer», comidas guardadas (crear, «Guardar como comida» desde el diario y añadirlas en un toque).
- Siguiente: recientes y frecuentes, búsqueda en vivo si el código no está (Open Food Facts → USDA), check-in de peso y medidas, entrenos, «Mis clientes» del entrenador.

## App Android

La app es esta misma web empaquetada con [Capacitor](https://capacitorjs.com) (MIT). El escáner usa la cámara dentro de la app con [ZXing](https://github.com/zxing-js) (Apache-2.0) cuando no hay `BarcodeDetector`.

Requisitos en el equipo que compila: Node 22, JDK 21 y Android SDK 36.

```bash
# 1. Dirección del servidor (HTTPS), sin barra final
export VITE_SERVER_URL=https://servidor.ejemplo.ts.net
# 2. Compila la web y la copia al proyecto Android
npm run app:sync
# 3. APK firmada (la clave de firma NUNCA va al repositorio)
cd android && ./gradlew assembleRelease
```

- El identificador `io.github.sleepycat93.coach` no cambia con el nombre: así cada versión se instala encima de la anterior.
- Firma siempre con la misma clave y publica su huella SHA-256 junto a la APK.
- AGPL: con cada APK publicada, enlaza el código exacto de esa versión (etiqueta de git). Compilada desde git, la app ya enlaza su commit en «Acerca de».
- El servidor necesita el fork de wger con CORS para `/allauth/app/` y la cabecera `X-Act-As-User` (rama `gt/app-cors`).
