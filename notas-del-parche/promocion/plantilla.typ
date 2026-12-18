// Plantilla oficial de afiches de parche para Smashturbanda
// Estetica alineada con design.md (Versus Mode Anime Aesthetic):
//   - Fondo plum charcoal (#120b18 / #1a0f1f), sin negro puro
//   - Acentos: oro (#ffcc00), P1 cian (#00ccff), P2 carmesi (#ff0055), energia verde (#00ff00)
//   - Composicion con corte diagonal, tarjetas cel-shaded con borde definido y cero emojis
// Compatible hacia atras con afiche-parche(parche:, fecha:, logo:, body) y seccion(titulo, color:).

#let c-bg-deep   = rgb("#120b18")
#let c-bg-main   = rgb("#1a0f1f")
#let c-surface   = rgb("#22152b")
#let c-surface-2 = rgb("#2a1b34")
#let c-border    = rgb("#463156")
#let c-text      = rgb("#e6e1eb")
#let c-muted     = rgb("#a497b3")
#let c-white     = rgb("#f8f6fa")
#let c-gold      = rgb("#e8ba1a") // Saturacion controlada (~80% per design.md)
#let c-cyan      = rgb("#1ab8db")
#let c-red       = rgb("#db1f5a")
#let c-green     = rgb("#24c960")

#let font-display = ("Inter Display", "Inter", "Roboto", "Liberation Sans")
#let font-body    = ("Inter", "Roboto", "Liberation Sans")
#let font-mono    = ("JetBrains Mono", "Liberation Mono")

// Etiqueta compacta para clasificar cambios (ej. NUEVO, BALANCE, FIX, MAPA)
#let etiqueta(texto, color: c-gold) = {
  box(
    fill: color.transparentize(82%),
    stroke: 0.9pt + color.transparentize(25%),
    radius: 3pt,
    inset: (x: 6pt, y: 2.5pt),
    baseline: 12%,
  )[
    #text(
      font: font-display,
      size: 7.2pt,
      weight: "bold",
      fill: color.lighten(12%),
      tracking: 0.8pt,
    )[#upper(texto)]
  ]
}

// Encabezado de seccion con barra vertical de corte y linea sutil
#let seccion(titulo, color: c-gold) = {
  v(14pt)
  block(width: 100%, breakable: false)[
    #grid(
      columns: (auto, auto, 1fr),
      column-gutter: 8pt,
      align: (left + horizon, left + horizon, left + horizon),
      box(width: 6pt, height: 18pt, fill: color, radius: 1.5pt),
      text(
        font: font-display,
        size: 12.5pt,
        weight: "bold",
        fill: c-white,
        tracking: 1.1pt,
      )[#upper(titulo)],
      line(length: 100%, stroke: 1.2pt + color.transparentize(55%)),
    )
  ]
  v(6pt)
}

// Tarjeta individual de novedad o correccion (borde lateral y sombra solida estilo comic)
#let tarjeta(titulo, tag: none, color: c-cyan, body) = {
  block(
    width: 100%,
    breakable: false,
    fill: c-surface,
    stroke: (
      left: 3.5pt + color,
      top: 0.8pt + c-border,
      right: 0.8pt + c-border,
      bottom: 1.5pt + c-bg-deep,
    ),
    radius: (right: 6pt, left: 2pt),
    inset: (x: 13pt, y: 10pt),
  )[
    #grid(
      columns: if tag != none { (1fr, auto) } else { (1fr,) },
      column-gutter: 8pt,
      align: (left + horizon, right + horizon),
      text(
        font: font-display,
        size: 10.6pt,
        weight: "bold",
        fill: c-white,
      )[#titulo],
      ..(if tag != none { (etiqueta(tag, color: color),) } else { () }),
    )
    #v(4pt)
    #set text(font: font-body, size: 9.6pt, fill: c-text)
    #set par(leading: 0.58em)
    #body
  ]
}

// Cuadricula limpia de tarjetas (por defecto 2 columnas)
#let cuadricula-tarjetas(cols: 2, ..items) = {
  grid(
    columns: (1fr,) * cols,
    column-gutter: 10pt,
    row-gutter: 10pt,
    ..items.pos(),
  )
}

// Bloque protagonista para la novedad principal o fix critico del parche
#let destacado(titulo, tag: "DESTACADO", color: c-gold, body) = {
  v(6pt)
  block(
    width: 100%,
    breakable: false,
    fill: c-bg-deep,
    radius: 8pt,
    inset: (right: 3.5pt, bottom: 3.5pt),
  )[
    #block(
      width: 100%,
      breakable: false,
      fill: gradient.linear(c-surface-2, c-surface, angle: 12deg),
      stroke: (left: 5pt + color, rest: 1pt + color.transparentize(45%)),
      radius: 7pt,
      inset: (x: 16pt, y: 13pt),
    )[
      #grid(
        columns: (auto, 1fr),
        column-gutter: 9pt,
        align: (left + horizon, left + horizon),
        etiqueta(tag, color: color),
        text(
          font: font-display,
          size: 12.2pt,
          weight: "bold",
          fill: c-white,
          tracking: 0.3pt,
        )[#titulo],
      )
      #v(6pt)
      #set text(font: font-body, size: 9.8pt, fill: c-text)
      #set par(leading: 0.62em)
      #body
    ]
  ]
  v(4pt)
}

// Franja horizontal de cifras clave (ej. "10" / "LUCHADORES")
#let barra-datos(..pares) = {
  let items = pares.pos()
  v(4pt)
  grid(
    columns: (1fr,) * items.len(),
    column-gutter: 8pt,
    ..items.map(it => {
      let col = if it.len() >= 3 { it.at(2) } else { c-gold }
      block(
        width: 100%,
        fill: c-surface,
        stroke: (top: 2.2pt + col, rest: 0.7pt + c-border),
        radius: 5pt,
        inset: (x: 10pt, y: 8pt),
      )[
        #align(center)[
          #text(font: font-display, size: 17pt, weight: "bold", fill: c-white)[#it.at(0)] \
          #v(1pt)
          #text(font: font-display, size: 7.4pt, weight: "bold", fill: col, tracking: 0.9pt)[#upper(it.at(1))]
        ]
      ]
    }),
  )
  v(4pt)
}

// Bloque sobrio para agradecimientos o nota de cierre
#let bloque-credito(titulo: "Agradecimientos", body) = {
  v(10pt)
  block(
    width: 100%,
    breakable: false,
    fill: c-surface.transparentize(25%),
    stroke: (left: 3pt + c-green, rest: 0.7pt + c-border),
    radius: 5pt,
    inset: (x: 13pt, y: 9pt),
  )[
    #text(font: font-display, size: 8.5pt, weight: "bold", fill: c-green, tracking: 1pt)[#upper(titulo)]
    #v(3pt)
    #set text(font: font-body, size: 9.4pt, fill: c-text)
    #body
  ]
}

// Envoltorio principal del afiche
#let afiche-parche(
  parche: "1.0.0",
  fecha: "2026-12-18",
  subtitulo: "ACTUALIZACIÓN DE COMBATE",
  etiqueta-superior: "NOTAS DEL PARCHE",
  logo: none,
  body,
) = {
  set page(
    width: 21cm,
    height: auto,
    margin: (x: 1.55cm, top: 1.55cm, bottom: 1.4cm),
    fill: c-bg-deep,
    background: align(top + left, block(
      width: 100%,
      height: 100%,
      inset: 0pt,
      fill: gradient.linear(rgb("#161026"), c-bg-main, rgb("#1c1020"), angle: 120deg),
    )[
      // Lavado diagonal sutil P1 (cian) arriba-izquierda
      #place(top + left,
        polygon(
          fill: c-cyan.transparentize(94%),
          (0%, 0%), (64%, 0%), (34%, 100%), (0%, 100%),
        )
      )
      // Lavado diagonal sutil P2 (carmesi) abajo-derecha
      #place(top + left,
        polygon(
          fill: c-red.transparentize(94%),
          (64%, 0%), (100%, 0%), (100%, 100%), (34%, 100%),
        )
      )
      // Linea divisoria diagonal principal estilo Versus (oro contenido)
      #place(top + left,
        polygon(
          fill: c-gold.transparentize(78%),
          (63.8%, 0%), (64.3%, 0%), (34.3%, 100%), (33.8%, 100%),
        )
      )
      // Acento fino superior e inferior
      #place(top + left, rect(width: 100%, height: 4pt, fill: gradient.linear(c-cyan, c-gold, c-red)))
      #place(bottom + left, rect(width: 100%, height: 3pt, fill: gradient.linear(c-red, c-gold, c-cyan)))
      // Marcas geometricas discretas en esquinas (HUD fighting game)
      #place(top + left, dx: 0.55cm, dy: 0.55cm,
        box(width: 14pt, height: 14pt, stroke: (top: 1.5pt + c-cyan.transparentize(45%), left: 1.5pt + c-cyan.transparentize(45%)))
      )
      #place(top + right, dx: -0.55cm, dy: 0.55cm,
        box(width: 14pt, height: 14pt, stroke: (top: 1.5pt + c-red.transparentize(45%), right: 1.5pt + c-red.transparentize(45%)))
      )
      #place(bottom + left, dx: 0.55cm, dy: -0.55cm,
        box(width: 14pt, height: 14pt, stroke: (bottom: 1.5pt + c-gold.transparentize(50%), left: 1.5pt + c-gold.transparentize(50%)))
      )
      #place(bottom + right, dx: -0.55cm, dy: -0.55cm,
        box(width: 14pt, height: 14pt, stroke: (bottom: 1.5pt + c-gold.transparentize(50%), right: 1.5pt + c-gold.transparentize(50%)))
      )
    ]),
  )

  set text(
    font: font-body,
    fill: c-text,
    size: 10pt,
    lang: "es",
  )

  set par(leading: 0.65em, justify: false)
  set list(
    indent: 2pt,
    body-indent: 7pt,
    spacing: 8pt,
    marker: box(baseline: -18%, width: 5pt, height: 5pt, fill: c-gold, radius: 1pt),
  )

  // Masthead principal estilo cartel de torneo / arcade
  block(
    width: 100%,
    fill: gradient.linear(rgb("#261630"), rgb("#191021"), angle: 112deg),
    stroke: (
      top: 1.4pt + c-border,
      left: 5pt + c-gold,
      right: 1.4pt + c-border,
      bottom: 2.5pt + c-gold,
    ),
    radius: (top-left: 3pt, bottom-left: 3pt, top-right: 10pt, bottom-right: 10pt),
    inset: (x: 20pt, y: 17pt),
  )[
    #grid(
      columns: if logo != none { (auto, 1fr, auto) } else { (1fr, auto) },
      column-gutter: 14pt,
      align: horizon,
      ..(if logo != none { (logo,) } else { () }),
      [
        #etiqueta(etiqueta-superior, color: c-gold)
        #v(5pt)
        #text(
          font: font-display,
          size: 31pt,
          weight: "bold",
          fill: c-white,
          tracking: 1.8pt,
        )[SMASHTURBANDA]
        #v(2pt)
        #grid(
          columns: (28pt, auto),
          column-gutter: 8pt,
          align: horizon,
          line(length: 100%, stroke: 2pt + c-cyan),
          text(
            font: font-display,
            size: 10pt,
            weight: "bold",
            fill: c-gold,
            tracking: 1.6pt,
          )[#upper(subtitulo)],
        )
      ],
      align(right)[
        #block(
          fill: c-bg-deep,
          stroke: (left: 3pt + c-cyan, rest: 0.9pt + c-border),
          radius: 4pt,
          inset: (x: 11pt, y: 6pt),
        )[
          #text(font: font-display, size: 6.8pt, fill: c-muted, tracking: 1pt)[VERSIÓN] \
          #text(font: font-mono, size: 14pt, weight: "bold", fill: c-cyan)[#parche]
        ]
        #v(5pt)
        #block(
          fill: c-bg-deep,
          stroke: (left: 3pt + c-red, rest: 0.9pt + c-border),
          radius: 4pt,
          inset: (x: 11pt, y: 5pt),
        )[
          #text(font: font-display, size: 6.8pt, fill: c-muted, tracking: 1pt)[FECHA] \
          #text(font: font-body, size: 9pt, weight: "medium", fill: c-white)[#fecha]
        ]
      ],
    )
  ]

  v(8pt)

  // Cuerpo del afiche
  body

  // Pie de pagina editorial
  v(18pt)
  line(length: 100%, stroke: 0.8pt + c-border)
  v(6pt)
  grid(
    columns: (1fr, auto, 1fr),
    align: (left + horizon, center + horizon, right + horizon),
    text(font: font-display, size: 7.5pt, fill: c-muted, tracking: 1pt)[SMASHTURBANDA  /  PLATFORM FIGHTER P2P],
    grid(
      columns: (8pt, 8pt, 8pt),
      column-gutter: 4pt,
      rect(width: 8pt, height: 3pt, fill: c-cyan),
      rect(width: 8pt, height: 3pt, fill: c-gold),
      rect(width: 8pt, height: 3pt, fill: c-red),
    ),
    text(font: font-mono, size: 7.5pt, fill: c-muted)[v#parche  |  #fecha],
  )
}
