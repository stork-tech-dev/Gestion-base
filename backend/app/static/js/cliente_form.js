/* Formulario de cliente (macro components/cliente_form.html): datos vacíos y
   cuerpo del request de alta/edición. ÚNICA definición, la usan el listado de
   clientes (clientes.js) y el alta rápida de la pantalla de venta (venta.js). */
(function () {
  'use strict';

  window.clienteFormulario = {
    vacio: () => ({
      id: null, nombre: '', dni: '', cuit: '', condicion_iva: 'consumidor_final',
      domicilio: '', codigo_postal: '', localidad: '', telefono: '', email: '',
    }),
    // Campos opcionales vacíos → null (la API los guarda como NULL).
    cuerpo: (form) => ({
      nombre: form.nombre,
      dni: window.textoONull(form.dni),
      cuit: window.textoONull(form.cuit),
      condicion_iva: form.condicion_iva,
      domicilio: window.textoONull(form.domicilio),
      codigo_postal: window.textoONull(form.codigo_postal),
      localidad: window.textoONull(form.localidad),
      telefono: window.textoONull(form.telefono),
      email: window.textoONull(form.email),
    }),
  };
})();
