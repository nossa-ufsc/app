# Correções no OpenStreetMap para os mapas dos campi

Como usar: entrar em openstreetmap.org (conta pessoal), abrir cada link (abre o editor iD já no objeto),
editar as tags indicadas e salvar com o comentário sugerido. Fonte de imagem no iD: "Esri World Imagery"
(permitida no OSM). **Não usar Google Maps/Street View como fonte** — é proibido pela licença do OSM.

Depois das edições, atualizar os rótulos em `campi/<chave>/config.json` e regerar o mapa:
`REBAIXAR_OSM=1 scripts/campus-map/run_campus.sh <chave>`.

## A. Pode editar já (fonte oficial ou medição)

### Joinville — sede Perini (fonte: mapa oficial "Oriente-se" e joinville.ufsc.br/campus)
| Objeto | Hoje | Mudar para |
| --- | --- | --- |
| [way 766673422](https://www.openstreetmap.org/edit?way=766673422) | `name=Bloco Central` | `name=Bloco C`, `description=Restaurante Universitário, convivência e vestiários`, `operator=Universidade Federal de Santa Catarina` |
| [way 766673421](https://www.openstreetmap.org/edit?way=766673421) | `name=Bloco L` | `name=Bloco L1`, `operator=Universidade Federal de Santa Catarina` |
| [way 766673423](https://www.openstreetmap.org/edit?way=766673423) | Bloco U | acrescentar `operator=Universidade Federal de Santa Catarina` |
| Bloco L2 | não existe | **desenhar** o prédio pequeno ao sul do estacionamento (pela imagem Esri), `building=university`, `name=Bloco L2` |

Comentário: `UFSC Joinville: nomes dos blocos conforme mapa oficial do campus`.
Não mexer no "Bloco M" do OSM (way 791750552): é a letra do condomínio Perini (Bühler), não da UFSC.

### Blumenau — sede Salto do Norte (fonte: levantamento aéreo de SC, 16,1 m medidos; site da UFSC: "uma edificação de cinco pavimentos")
| Objeto | Hoje | Mudar para |
| --- | --- | --- |
| [way 396530719](https://www.openstreetmap.org/edit?way=396530719) | `building:levels=3` | `building:levels=5` |

### Curitibanos (fonte: curitibanos.ufsc.br e imagem Esri)
| Objeto | Hoje | Mudar para |
| --- | --- | --- |
| [way 360075885](https://www.openstreetmap.org/edit?way=360075885) | prédio com `amenity=university` | tirar `amenity=university` do prédio (fica só `building=university`) |
| contorno do campus | não existe | **desenhar** o terreno da sede (Rod. Ulysses Gaboardi, 3000; ~24,6 ha, lado sul da rodovia) com `amenity=university`, `name=UFSC Campus Curitibanos`, `operator=Universidade Federal de Santa Catarina` |
| prédio de ~1.050 m² | não existe | **desenhar** o prédio em -27.28359, -50.53607 (aparece na imagem e no Overture) com `building=university` — nome só depois de confirmar (ver B) |

## B. Precisa de alguém do campus confirmar antes

| Campus | Objeto | Hipótese (não confirmada) |
| --- | --- | --- |
| Curitibanos | [way 360075885](https://www.openstreetmap.org/edit?way=360075885) | é o **CBS-01** |
| Curitibanos | prédio novo de ~1.050 m² | qual bloco é |
| Blumenau Salto do Norte | [way 396530719](https://www.openstreetmap.org/edit?way=396530719) / [way 396530718](https://www.openstreetmap.org/edit?way=396530718) | o de 5 andares é o **Bloco B** (aulas, biblioteca, secretarias); o de 2 andares é o **Bloco A** (laboratórios) |
| Blumenau Velha | [way 360392720](https://www.openstreetmap.org/edit?way=360392720) / [way 360392721](https://www.openstreetmap.org/edit?way=360392721) | nomes dos dois prédios |
| Araranguá Jardim das Avenidas | [way 596714894](https://www.openstreetmap.org/edit?way=596714894) (+ 893, 895, 896) | grupo sudeste = **Blocos A e B** — e qual parte é A e qual é B |
| Araranguá Jardim das Avenidas | [way 596714897](https://www.openstreetmap.org/edit?way=596714897) (+ 898, 899, 900) | grupo noroeste = **Bloco C** (laboratórios C1–C3) |
| Araranguá Mato Alto | [way 559153371](https://www.openstreetmap.org/edit?way=559153371) | é o **CTS01**; prédio inacabado do outro lado da rua seria o CTS03 |
| Joinville | Bloco M | onde fica (sudoeste do campus, segundo o mapa oficial) |

Mensagem pronta para mandar a alguém de cada campus: "Estamos montando um mapa do campus no app Nossa UFSC.
Pode confirmar o nome dos prédios nestes links (abre o mapa)?" + os links da tabela.

## Prédios novos que faltam no OSM

| Unidade | Prédio | O que fazer |
| --- | --- | --- |
| Florianópolis | Viva Trindade (Rua Prof. Simão José Hess, 190; o Angeloni já é o nó [12730052101](https://www.openstreetmap.org/node/12730052101)) | **desenhar** o contorno pela imagem Esri, `building=retail` ou `building=apartments`, `name=Viva Trindade`. Enquanto não existir, ele vem de `extras` em `campi/florianopolis/config.json`; quando entrar no OSM, apagar de lá. |
