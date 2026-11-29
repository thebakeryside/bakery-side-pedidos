# The Bakery Side · Pedidos

Sistema propio de pedidos a domicilio, sin comisiones de apps de delivery.

| Página | Para quién | Qué hace |
| --- | --- | --- |
| `/` | Clientes | Menú, carrito, ubicación en el mapa, envío calculado, agenda y pago |
| `/pedido?t=…` | Clientes | Seguimiento del pedido |
| `/pago` | Clientes | Página de regreso de Payphone; confirma el pago |
| `/cocina` | Dueños | Pedidos en tiempo real, transferencias, motorizados, menú y ajustes |
| `/cotizacion?t=…` | Clientes | Cotización con enlace propio; se descarga como PDF |
| `/moto` | Motorizados | Sus entregas, ruta en Maps/Waze y botones de recogido/entregado |
| `/mama?k=…` | Mom (vende por su cuenta) | Anota a quién le vende, qué y para qué día, y si ya le pagaron. Sin cuenta: entra con el enlace secreto (tabla `sellers`, funciones `seller_*`, migración 048). Cocina ve sus pedidos juntos en una tarjeta por día |

## Partes

- **`public/`**: el sitio web estático, publicado en Cloudflare Pages (directorio de salida `public`, sin comando de compilación).
- **`supabase/functions/api/`**: la función del servidor (Supabase Edge Function `api`). Calcula precios, envío y horarios del lado del servidor, crea pedidos y confirma pagos con Payphone.
- **`supabase/migrations/`**: cambios a la base de datos. El esquema inicial (tablas, permisos y la función `track_order`) se aplicó directamente en el proyecto `bakery-side-pedidos`.

## Secretos (Supabase → Edge Functions → Secrets)

| Nombre | Para qué |
| --- | --- |
| `PAYPHONE_TOKEN` | Token de la aplicación web en Payphone Developer |
| `PAYPHONE_STORE_ID` | Store ID de la tienda en Payphone |
| `GOOGLE_MAPS_SERVER_KEY` | Opcional. Distancia por calles con Google Routes; si falta se usa línea recta × 1,4 |

Nunca se guardan claves en este repositorio. La clave publicable de Supabase en `public/assets/config.js` está hecha para ir en el navegador.

## Envío

`envío = máx(base, base + precio_km × (km − km_incluidos))`, redondeado hacia arriba a $0,25. Los valores se editan en `/cocina` → Ajustes.

## Temporada navideña

`public/assets/temporada.js` y `temporada.css` visten las páginas del cliente entre dos fechas (por defecto del 9 nov 2026 al 6 ene 2027) y se apagan solas. Las fechas, el interruptor y los últimos días para pedir se cambian en Master → Ajustes → Temporada navideña (guarda `productos/temporada/navidad.json`). Vista previa: `/?navidad=1` (y `&acto=adviento|fiestas|reyes`); `/?navidad=0` la quita.

## Cotizaciones

Cocina → Cotizaciones (y Master → Cotizaciones), solo para la cuenta master porque usa los costos. Cálculos en `public/assets/quote-calc.js`; pantalla en `cotizaciones.js`; página del cliente `cotizacion.html` (lee la función `quote_public`, que nunca devuelve costos).

- **Meta** (60 %): precio sugerido para lo que no está en el menú (desde una receta de Costos + envase).
- **Piso** (45 %): ningún descuento automático deja menos; bajarlo a mano pide confirmación.
- **Tramos** por cantidad (se suma la categoría) y **tope por producto** (`products.quote_max_disc`; bebidas 10 %). Se editan en Cotizaciones → Reglas de descuento (tabla `quote_rules`).

## Recetas (modo cocina)

Cocina → 📖 Recetas, pensado para el celular. Lee las recetas de Master → Costos con `kitchen_recipes()` (sin costos; cualquier cuenta de cocina) y guarda los pasos con `save_recipe_steps()` en `cost_recipes.steps` (migración 051). Pantalla oscura y siempre encendida (Screen Wake Lock), lote ×½–×3 o "quiero N", ingredientes con check, paso a paso con botones grandes, tocar a la derecha o deslizar, temporizadores con alarma. Código en `recetas.js` y `recetas.css`.

## Extensión "TBS · Mapas de WhatsApp"

`extension/tbs-mapas-whatsapp/` (Chrome, se carga como extensión descomprimida en la laptop de cocina). Cuando la app de WhatsApp para computadora abre una ubicación en el navegador, la extensión la manda a Cocina: si `/cocina` ya está abierta le envía el evento `tbs-ubicacion`; si no, abre `/cocina?ubicacion=lat,lng`. Cocina abre "＋ Pedido WhatsApp" (`manualIncoming` en `manual.js`) con la ubicación y el envío calculado; si el formulario ya tenía un cliente con ubicación, ese pedido pasa a Borradores. Instrucciones en `LEEME.txt`.
