---
title: Exhibitions
pageOptions:
  showInMenu: true
  menuPlacement: about
  menuOrder: 10
  showTitle: true
  titleSize: normal
  description: "Exhibitions and events."
draft: true
blocks:
  - type: text
    heading: ""
    text: "This is an example page that shows every block type. It is a draft, so it stays hidden on the live site until *Taslak* is switched off."
    textSize: large
    textAlign: left
    width: normal
  - type: textImage
    heading: "Section title"
    text: "Text next to the image goes here."
    image: /src/assets/uploads/pd-little-nemo-02.jpg
    caption: "Image caption"
    alt: ""
    imagePosition: right
    imageSize: medium
    textSize: normal
    textAlign: left
    verticalAlign: center
  - type: spacer
    size: medium
    line: true
  - type: heading
    text: "Another heading"
    size: normal
    align: left
  - type: gallery
    images:
      - /src/assets/uploads/pd-hashira-e-01.jpg
      - /src/assets/uploads/pd-hashira-e-02.jpg
      - /src/assets/uploads/pd-planet-comics-71.jpg
    columns: "3"
    gap: thin
    crop: square
  - type: image
    image: /src/assets/uploads/pd-little-nemo-03.jpg
    caption: "Image caption"
    alt: ""
    size: large
    align: center
  - type: button
    label: "Get in touch"
    url: /about/contact
    style: box
    align: left
---
