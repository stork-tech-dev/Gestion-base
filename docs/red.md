# Prueba de salida a internet

Comando ejecutado (una sola vez):

```
curl -sS -m 5 https://example.com
```

Salida literal de curl (stderr, exit code 56):

```
curl: (56) CONNECT tunnel failed, response 403
```

Nota (no es salida de curl): el sandbox bloqueó la conexión saliente a `example.com:443` porque el host no está en la lista de permitidos (`deny network-outbound example.com:443`). No se reintentó por otras vías.
