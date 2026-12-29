# Fixtures

`demo/` alimenta o modo demo e os testes. Cada arquivo é um sentido de uma linha, no formato das respostas da Olho Vivo (`linha` e `paradas`), mais o `trajeto` usado pelo simulador.

- **Origem:** relações de linhas do OpenStreetMap, © colaboradores do OpenStreetMap, sob a [ODbL](https://opendatacommons.org/licenses/odbl/). Gere de novo com `npm run fixtures:osm`; para baixar dados novos, apague `.data/osm` antes.
- **Quais linhas:** 226, todas com ida e volta. Das 393 linhas da SPTrans com os dois sentidos no OpenStreetMap, ficaram de fora as que tinham menos de 8 paradas com código, mais de 15% das paradas sem código ou traçado interrompido. A cidade tem mais linhas do que essas.
- **Paradas:** nome, posição e código reais, como estão no OpenStreetMap (o `gtfs_id` do OSM é o código da SPTrans).
- **Linhas:** letreiro real; o código `cl` (a partir de 90001) é fictício.
- **Ônibus:** nenhum é real. Prefixos, posições e horários saem do simulador.

Com um token, `npm run fixtures:gravar -- 875A-10` substitui `linha` e `paradas` por respostas reais da Olho Vivo. O gravador guarda apenas os campos do esquema: sem token, cookie ou cabeçalhos.
