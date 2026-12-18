#import "plantilla.typ": (
  afiche-parche, seccion, tarjeta, cuadricula-tarjetas, destacado, barra-datos, bloque-credito,
  c-gold, c-cyan, c-red, c-green,
)

#show: doc => afiche-parche(
  parche: "1.0.0",
  fecha: "2026-12-18",
  subtitulo: "EDICIÓN 2.5D  /  LANZAMIENTO OFICIAL",
  etiqueta-superior: "NOTAS DEL PARCHE",
  doc,
)

#barra-datos(
  ("2.5D", "Motor gráfico", c-cyan),
  ("10", "Luchadores", c-gold),
  ("9", "Escenarios", c-red),
  ("P2P", "Online directo", c-green),
)

#destacado(
  "Nuevo Motor Visual 2.5D",
  tag: "DESTACADO",
  color: c-gold,
)[
  El combate da el salto a perspectiva 2.5D con estilo cel-shaded mate y limpio, cámara dinámica que
  sigue la acción, sombras de contacto bajo cada personaje y animaciones fluidas, pensado para seguir
  corriendo rápido en equipos de bajos recursos. Los menús y el HUD conservan su funcionamiento habitual.
]

#seccion("Nuevas características y mejoras", color: c-cyan)

#cuadricula-tarjetas(
  cols: 2,
  tarjeta("9 Escenarios Rediseñados", tag: "Mapas", color: c-cyan)[
    Arenas con profundidad, fondos animados y cielos propios para *Battlefield*, *Destination*,
    *Móvil*, *Islas*, *Castillo*, *Pirámide*, *Volcán*, *Nave Aérea* y *Templo*, incluyendo
    plataformas rompibles que muestran grietas y silueta al regenerarse.
  ],
  tarjeta("Proyectiles y Efectos", tag: "Combate", color: c-gold)[
    La bola de fuego de *Mago* ahora vuela como un cometa con estela de brasas y humo, junto a un
    orbe de carga giratorio; se renuevan también la flecha de *Zoner*, las bombas (con aviso de
    radio en *Bomberman*) y la garra con cadena 3D de *Blitzcrank*.
  ],
  tarjeta("10 Luchadores Articulados", tag: "Estilo", color: c-green)[
    Cuerpos con silueta marcada, giros en doble salto, squash & stretch, estelas en dashes, alas
    de varias plumas en *Palomo*, cuerpo hueco y vínculo de alma en *Yone*, escudos renovados y
    reacciones más claras en cada golpe.
  ],
  tarjeta("Caras Personalizadas", tag: "Visual", color: c-red)[
    Al elegir un nombre con retrato propio, la foto recortada se integra directamente sobre el
    cuello y los hombros del personaje, sin borde circular, girando hacia la dirección del combate
    y ajustando la antena en *Bomberman*.
  ],
)

#v(8pt)

#tarjeta("Cámara Dinámica y Lectura de Combate", tag: "Mejora", color: c-cyan)[
  Zoom suave según la separación de los jugadores, cámara lenta en la última vida, ondas de
  choque y rayos de eliminación más sobrios, números flotantes de daño e indicadores en el borde
  de la pantalla cuando un luchador queda fuera de vista. Compatible con *preferencia de movimiento reducido*.
]

#seccion("Correcciones de errores", color: c-red)

#tarjeta("Combate y Partidas Online", tag: "Fix", color: c-red)[
  - Se corrigió el cálculo de daño de las bombas del objeto *Yahu Strike*.
  - Se eliminaron golpes fantasma del giro aéreo de *Gordo* tras ser eliminado o reiniciar la partida.
  - Se corrigieron las partículas de impacto en modo Invitado para que se muestren correctamente durante las partidas online P2P.
]

#bloque-credito(titulo: "Disponible ahora")[
  Recarga el navegador (o usa `Ctrl+Shift+R`) para asegurar que se cargue la versión *1.0.0* sin archivos antiguos en caché.
]
