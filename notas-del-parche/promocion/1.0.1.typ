#import "plantilla.typ": (
  afiche-parche, seccion, tarjeta, cuadricula-tarjetas, destacado, barra-datos, bloque-credito,
  c-gold, c-cyan, c-red, c-green,
)

#show: doc => afiche-parche(
  parche: "1.0.1",
  fecha: "2026-12-18",
  subtitulo: "EXPERIENCIA MÓVIL Y ONLINE  /  PARCHE OFICIAL",
  etiqueta-superior: "NOTAS DEL PARCHE",
  doc,
)

#barra-datos(
  ("8-DIR", "Joystick táctil", c-cyan),
  ("4", "Modos gráficos", c-gold),
  ("P2P", "Lobby corregido", c-green),
  ("FIX", "Proyectiles online", c-red),
)

#destacado(
  "Mejor Experiencia en Celular y Online",
  tag: "DESTACADO",
  color: c-gold,
)[
  Esta actualización renueva por completo los controles táctiles, añade opciones de calidad gráfica
  para jugar fluido en cualquier teléfono y corrige los fallos más importantes del modo multijugador
  online en la selección de personajes y la visibilidad de proyectiles.
]

#seccion("Nuevas características y mejoras", color: c-cyan)

#cuadricula-tarjetas(
  cols: 2,
  tarjeta("Joystick y Arco Táctil", tag: "Móvil", color: c-cyan)[
    Se reemplazó la cruceta por un joystick virtual de 8 direcciones más preciso y suave. Los
    botones de acción ahora forman un arco cómodo para el pulgar derecho, con soporte multitáctil
    y deslizamiento continuo entre ellos.
  ],
  tarjeta("Selector de Calidad Gráfica", tag: "Opciones", color: c-gold)[
    Ahora puedes elegir en *Opciones* entre cuatro modos: *Automático*, *2.5D Ligero* (activado
    por defecto en celular), *2.5D Alto* y *2D Clásico* para obtener la máxima fluidez en equipos
    más antiguos.
  ],
)

#v(8pt)

#tarjeta("Pantalla Completa y Pausa Móvil", tag: "Comodidad", color: c-green)[
  Se agregaron botones compactos en la esquina superior derecha para entrar o salir de pantalla
  completa en cualquier momento y pausar partidas locales o contra la CPU desde el teléfono. El
  aviso de rotación ahora incluye la opción *Continuar así* para no interrumpir tu sesión.
]

#seccion("Correcciones de errores", color: c-red)

#tarjeta("Online Multijugador y Móvil", tag: "Fix", color: c-red)[
  - *Selección de personaje en lobby online*: se corrigió el fallo que dejaba siempre a *Mago* seleccionado al elegir otro luchador.
  - *Proyectiles visibles en online*: ahora los jugadores invitados ven correctamente las bolas de fuego, las flechas, las bombas aéreas, la cadena del gancho de *Blitzcrank* y el aviso urgente de las bombas de *Bomberman*.
  - *Botón de objeto (OBJ) en online*: ahora el uso de objetos y agarres desde el cliente invitado se transmite correctamente durante la partida.
  - *Pantalla completa y aviso de rotación*: el aviso ya no vuelve a aparecer en medio de una partida, al abrir el teclado para pegar el código de sala ni al salir de pantalla completa.
  - *Cierre de controles táctiles*: los controles móviles se ocultan correctamente al terminar la partida o volver al lobby.
]

#bloque-credito(titulo: "Disponible ahora")[
  Recarga el navegador (o usa `Ctrl+Shift+R`) para asegurarte de jugar la versión *1.0.1* sin archivos antiguos en caché.
]
