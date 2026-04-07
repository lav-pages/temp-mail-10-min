# Plan: Temp Mail (Correo Temporal 10 min)

## Objetivo
Ofrecer correo temporal de corta duración para registros rápidos en sitios no confiables.

## Alcance MVP (web + backend mínimo)
- Frontend una sola página:
  - Crear buzón temporal
  - Mostrar dirección copiable
  - Listar mensajes recibidos
- Backend:
  - Crear/gestionar buzones con expiración de 10 minutos
  - Endpoint para consultar mensajes

## Flujo de usuario (1 paso)
1. Usuario genera correo temporal.
2. Copia dirección y revisa inbox en esa misma página.

## Requisitos funcionales
- Vida útil exacta del buzón: 10 minutos.
- Expiración automática y limpieza de datos.
- Polling o actualización periódica del inbox.

## Requisitos no funcionales
- Prioridad en privacidad y antiabuso.
- Escalable para alto tráfico.
- Observabilidad mínima (logs y métricas básicas).

## Implementación sugerida (arquitectura)
- Frontend SPA ligera.
- Backend API con almacenamiento temporal (Redis recomendado por TTL nativo).
- Integración con proveedor SMTP/recepción de correo o servicio especializado.
- Rate limit por IP y fingerprint.

## Seguridad y cumplimiento
- No prometer anonimato absoluto.
- Políticas antiabuso (bloqueo dominios/casos de spam).
- Retención mínima y borrado automático.

## Criterios de aceptación
- Se genera correo temporal funcional.
- Los mensajes llegan y se muestran antes de expirar.
- A los 10 minutos, buzón y mensajes dejan de estar disponibles.

## Tareas de ejecución
1. Definir proveedor de recepción de correos.
2. Implementar API de creación/lectura con TTL.
3. Construir interfaz de inbox temporal.
4. Agregar expiración visible (contador).
5. Probar flujo completo y casos de expiración.

