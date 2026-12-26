# Fixtures

`demo/` alimenta o modo demo e os testes. Cada arquivo é um sentido de uma linha, no formato das respostas da Olho Vivo (`linha` e `paradas`), mais o `trajeto` usado pelo simulador.

- **Origem:** relações de linhas do OpenStreetMap, © colaboradores do OpenStreetMap, sob a [ODbL](https://opendatacommons.org/licenses/odbl/). Gere de novo com `npm run fixtures:osm`.
- **Paradas:** nome, posição e código reais (o `gtfs_id` do OSM é o código da SPTrans).
- **Linhas:** letreiro real; o código `cl` (90001 a 90004) é fictício.
- **Ônibus:** nenhum é real. Prefixos, posições e horários saem do simulador.

Com um token, `npm run fixtures:gravar -- 875A-10` substitui `linha` e `paradas` por respostas reais da Olho Vivo. O gravador guarda apenas os campos do esquema: sem token, cookie ou cabeçalhos.
