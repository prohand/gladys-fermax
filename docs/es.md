# Fermax

Controle sus videoporteros **Fermax Blue** (DUOX PLUS, monitores Wi-Fi VEO-XS / VEO-XL y cualquier videoportero compatible con la app móvil Fermax Blue / DuoxMe) desde Gladys: abrir las puertas, pulsar el botón F1, llamar al conserje, activar o desactivar la foto del visitante y seguir la conexión del videoportero y quién abrió la puerta.

La integración se comunica con la **nube de Fermax**, como la app móvil: el videoportero necesita conexión a internet y nada pasa por su red local.

## Instalación

1. En Gladys, abra **Integraciones** y luego la tienda de integraciones externas.
2. Busque **Fermax** y haga clic en **Instalar**.
3. Espere a que el contenedor arranque: la integración aparece en la lista.

## Configuración

Abra la pestaña **Configuración** de la integración:

- **Correo electrónico** y **Contraseña**: los de su cuenta Fermax Blue (la app móvil).
- **Credenciales OAuth de la app**: Fermax no publica ninguna API pública, así que Gladys actúa como la app Fermax Blue y necesita las credenciales de cliente OAuth de esa app. No se incluyen con la integración: extráigalas usted mismo del paquete Android de la app, siguiendo la [guía de la integración de Home Assistant](https://github.com/bvis/fermax-blue-hass#api-credentials) (su valor `fermax_auth_basic`). El campo acepta la cabecera completa `Basic ...`, solo su valor base64, o `client_id:client_secret`.
- **Intervalo de actualización**: frecuencia de lectura de los videoporteros en la nube (5 minutos por defecto, un minuto como mínimo).
- **Avanzado**: los servidores de producción de Fermax Blue (`oauth-pro-duoxme.fermax.io` y `pro-duoxme.fermax.io`). Cámbielos solo si Fermax traslada su API.

Guarde y haga clic en **Probar la conexión**: el botón lista los videoporteros encontrados en la cuenta. La contraseña y las credenciales se quedan en Gladys y nunca se escriben en los registros.

## Dispositivos

Cada videoportero vinculado a la cuenta aparece en la pestaña **Descubrimiento**; añada los que quiera. Un videoportero ofrece (nombres de las funciones en inglés, que puede renombrar en Gladys):

- un botón **Open ...** por cada puerta mostrada en la app;
- **F1 button** (el botón F1; su efecto depende de la instalación: una segunda puerta, una luz...);
- **Visitor photo**: activa o desactiva la foto automática de los visitantes;
- **Connection**: el estado indicado por la nube de Fermax (`Connected`, `Disconnected`);
- **Wi-Fi signal**: la señal del monitor, en barras;
- **Last door opening**: hora, puerta y cuenta de la última apertura.

Los estados se leen en el intervalo de actualización, solo para los videoporteros añadidos a Gladys.

## Escenas y paneles

**Disparadores**

- **Puerta abierta**: se abrió una puerta (desde la app o por otro miembro de la instalación). Filtro por videoportero. Variables: la puerta, quién la abrió y cuándo. La apertura se detecta en el historial de aperturas, en la siguiente actualización: el disparador sigue el intervalo de actualización. Las aperturas pedidas por el propio Gladys no se notifican, así que una escena no puede entrar en bucle.
- **Cambio de conexión del videoportero**: un videoportero se conectó o desconectó de la nube de Fermax. Filtros por videoportero y nuevo estado. Variable: el nuevo estado (`connected` o `disconnected`).

**Acciones**

- **Abrir una puerta Fermax**: abre una puerta del videoportero elegido; indique el nombre de la puerta (como en la app) o déjelo vacío para la primera. Salidas: `opened` (falso si la nube falló) y la puerta abierta (`door`).
- **Pulsar el botón F1**: salida `pressed`.
- **Llamar al conserje**: llama a la conserjería del edificio; salida `called`.
- **Leer el estado del videoportero**: lee el videoportero ahora. Salidas: `connected`, `wifi_signal`, `last_opening_at`, `last_opened_by`.

**Widget**

El widget **Videoportero Fermax** muestra un videoportero (el elegido en sus ajustes, o el primero de la cuenta): las últimas aperturas de puerta, la conexión, la señal Wi-Fi y la foto del visitante, con botones para abrir las puertas (se pide confirmación) y pulsar F1.

## Límites

- Las llamadas del timbre, el vídeo en directo y la conversación pasan por notificaciones push de Firebase y flujos de vídeo que solo recibe la app móvil: no están disponibles en Gladys.
- Fermax puede cambiar en cualquier momento su API privada o las credenciales de su app; la integración deja entonces de funcionar hasta su actualización.

## Ayuda

¿Una pregunta o un problema? Pregunte en el [foro de la comunidad Gladys](https://community.gladysassistant.com) o abra una issue en el [repositorio de GitHub](https://github.com/prohand/gladys-fermax/issues).
