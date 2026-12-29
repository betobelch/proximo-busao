<div align="center">

# Próximo Busão

**API em Node.js e TypeScript sobre a Olho Vivo da SPTrans: ônibus de São Paulo em tempo real, previsões, alertas e pontualidade.**

![Node.js](https://img.shields.io/badge/Node.js-5FA04E?style=flat-square&logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Fastify](https://img.shields.io/badge/Fastify-000000?style=flat-square&logo=fastify&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?style=flat-square&logo=postgresql&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-FF4438?style=flat-square&logo=redis&logoColor=white)
[![CI](https://github.com/betobelch/proximo-busao/actions/workflows/ci.yml/badge.svg)](https://github.com/betobelch/proximo-busao/actions/workflows/ci.yml)
[![Licença MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-blue?style=flat-square)](LICENSE)

🇧🇷 Português · [🇺🇸 English](README.en.md)

</div>

![Busca da linha 875A-10, ônibus andando no mapa, previsão em uma parada e gráfico de intervalos por hora](docs/demonstracao.gif)

> Gravado no modo demo, com o movimento dez vezes mais rápido. As linhas e as paradas são reais; os ônibus e os horários são simulados.

**[Abrir a demonstração](https://any.bittracos.workers.dev/demos/proximo-busao/)**: a interface com 226 linhas de São Paulo e o simulador rodando no navegador, sem servidor.

## O problema

A SPTrans publica a posição de todos os ônibus de São Paulo, mas a API oficial é difícil de usar. Os campos se chamam `cl`, `py`, `lt0`. A sessão depende de um cookie que expira sem aviso. Não há consulta de linha por código, busca de paradas por localização, tempo real nem histórico.

## A solução

Uma API com nomes legíveis, erros padronizados e documentação OpenAPI, que acrescenta o que falta na original:

| Olho Vivo                                      | Próximo Busão                                                                   |
| ---------------------------------------------- | ------------------------------------------------------------------------------- |
| `{"p":"11433","a":true,"py":-23.5,"px":-46.6}` | `{"prefixo":"11433","acessivel":true,"latitude":-23.5,"longitude":-46.6}`       |
| Login e cookie por conta de quem usa           | Uma sessão para toda a aplicação, renovada sozinha                              |
| Consultar de novo para ver se mudou            | Server-Sent Events, com uma consulta por linha para qualquer número de clientes |
| Só o momento atual                             | Intervalo médio e regularidade por hora, a partir do histórico                  |
| —                                              | Alertas por Telegram e webhook assinado                                         |

<img src="docs/celular.webp" alt="A mesma tela no celular: mapa no alto, letreiro da linha e lista de paradas" width="300">

## Tecnologias

- **Node.js 24**, **TypeScript** estrito e **Fastify 5**. **Zod** valida a configuração, as entradas e as respostas da SPTrans, e gera o OpenAPI.
- **PostgreSQL** com **Drizzle** e migrações versionadas. **Redis** para cache, sessão, limite de uso e filas (**BullMQ**).
- **Pino** para logs em JSON, com um ID por requisição.
- **Leaflet** e JavaScript puro na interface, sem etapa de build.
- **Vitest**, **MSW** e **Testcontainers**. **Docker Compose**.

### Arquitetura

```mermaid
flowchart LR
  C[Navegador ou cliente HTTP] -->|REST e SSE| A[API<br/>Fastify]
  A --> R[(Redis<br/>cache, sessão e filas)]
  A --> P[(PostgreSQL<br/>catálogo, histórico, alertas)]
  H[Worker de histórico] --> R
  H --> P
  L[Worker de alertas] --> R
  L --> P
  L -->|avisos| D[Telegram e webhooks]
  A & H & L --> K[Cliente Olho Vivo<br/>sessão, novas tentativas, disjuntor]
  K -->|MODO_DEMO=false| S[API da SPTrans]
  K -->|MODO_DEMO=true| F[Simulador e fixtures]
```

A API e os dois workers são processos separados que usam o mesmo cliente. O simulador entra no lugar da rede, abaixo da validação e da conversão: o modo demo percorre o mesmo código do modo real.

## Como rodar

### Modo demo, sem token

```bash
docker compose up --build
```

Abra <http://localhost:3400>. A documentação interativa fica em <http://localhost:3400/docs> e a especificação também está em [docs/openapi.json](docs/openapi.json).

### Com dados reais

1. Cadastre-se na [área de desenvolvedores da SPTrans](https://www.sptrans.com.br/desenvolvedores/) e gere um token.
2. Copie `.env.example` para `.env` e preencha:

   ```ini
   MODO_DEMO=false
   SPTRANS_TOKEN=seu-token
   INTERVALO_MINIMO_S=30
   ```

3. Rode `docker compose up --build`.

Para o Telegram, crie um bot no [@BotFather](https://t.me/BotFather) e preencha `TELEGRAM_BOT_TOKEN`.

### Desenvolvimento

```bash
npm ci
cp .env.example .env
docker compose up -d postgres redis   # sem Docker: npm run infra:local
npm run db:migrar
npm run dev                           # API
npm run dev:historico                 # em outro terminal
npm run dev:alertas                   # em outro terminal
```

| Comando                                 | O que faz                                                            |
| --------------------------------------- | -------------------------------------------------------------------- |
| `npm run test:unit`                     | Testes unitários, sem infraestrutura                                 |
| `npm run test:integracao`               | Testes com PostgreSQL e Redis reais, em contêineres¹                 |
| `npm run test:cobertura`                | Todos os testes, com cobertura mínima de 80%                         |
| `npm run lint` e `npm run typecheck`    | ESLint, Prettier e tipos                                             |
| `npm run paradas:importar -- stops.txt` | Carrega todas as paradas da cidade a partir do GTFS da SPTrans       |
| `npm run fixtures:gravar -- 875A-10`    | Troca linha e paradas do demo por respostas reais (precisa de token) |
| `npm run fixtures:osm`                  | Refaz as linhas do demo a partir do OpenStreetMap                    |
| `npm run exportar:demo`                 | Gera a interface sem servidor, com o simulador no navegador          |

¹ Sem Docker, defina `TESTE_DATABASE_URL` e `TESTE_REDIS_URL`. Os testes apagam o que houver nesses bancos.

## Exemplos

```bash
curl 'localhost:3400/linhas?busca=875A'
curl 'localhost:3400/linhas/90001/veiculos'
curl 'localhost:3400/paradas/proximas?lat=-23.5614&lng=-46.6559&raio=600'
curl 'localhost:3400/paradas/370010319/previsao'
curl 'localhost:3400/linhas/90001/intervalos?tipoDia=util'
curl -N 'localhost:3400/linhas/90001/ao-vivo'
```

```json
{
  "dados": {
    "horarioConsulta": "23:26",
    "veiculos": [
      {
        "prefixo": "9000139",
        "acessivel": true,
        "latitude": -23.537356,
        "longitude": -46.668093,
        "atualizadoEm": "2026-12-26T02:26:24.376Z"
      }
    ]
  },
  "meta": { "atualizadoEm": "2026-12-26T02:26:24.376Z", "desatualizado": false, "simulado": true }
}
```

Criar um alerta, “me avise quando a linha estiver a 10 minutos da parada”:

```bash
curl localhost:3400/alertas -H 'content-type: application/json' -d '{
  "linhaId": 90001, "paradaId": 370010319, "minutos": 10,
  "dias": [1,2,3,4,5], "horaInicio": "07:00", "horaFim": "09:00",
  "canal": { "tipo": "webhook", "url": "https://exemplo.com.br/busao" }
}'
```

A resposta traz a `chave`, que consulta e apaga o alerta, e o `segredo`, que confere a assinatura do webhook. As duas só aparecem ali. A coleção completa está em [docs/requisicoes.http](docs/requisicoes.http).

## Decisões técnicas

- **Fastify:** o esquema de cada rota valida, serializa e documenta ao mesmo tempo, então o OpenAPI não se descola do código.
- **SSE em vez de WebSocket:** os dados só vão do servidor para o cliente, e o navegador já reconecta sozinho com `EventSource`.
- **Drizzle em vez de Prisma:** as consultas de histórico são SQL agregado, que ele expressa sem gerar cliente nem binário.
- **Cache como guardião do intervalo mínimo:** toda leitura passa por uma trava no Redis. Quando o valor vence, um único processo consulta a SPTrans e os outros aproveitam. Posições e previsões valem `INTERVALO_MINIMO_S`; linhas e paradas, um dia.
- **Valor antigo é melhor que erro:** se a SPTrans cair, a API devolve o último valor conhecido com `desatualizado: true`. Os alertas ignoram valores antigos, para não avisar na hora errada.
- **Sessão no Redis:** a API e os workers dividem um cookie, e uma trava impede dois logins ao mesmo tempo. O Redis não deve ficar exposto.
- **Catálogo no PostgreSQL:** guarda toda linha e parada já vista, porque a Olho Vivo não busca linha por código nem parada por posição.
- **Intervalos medidos por passagem:** um ônibus “passou” pela parada quando o trecho entre duas posições chega a 80 m dela, mesmo sem nenhuma posição exata ali. Intervalos que atravessam falhas na coleta são descartados.
- **Regularidade pelo coeficiente de variação** (desvio ÷ média), a medida do _Transit Capacity and Quality of Service Manual_.
- **Um aviso por janela garantido pelo banco:** uma restrição única reserva o aviso antes do envio, e o que ficar pendente volta para a fila.
- **Telegram com vínculo pelo próprio usuário:** quem cria o alerta não informa a conversa. Ela só é ligada quando a pessoa abre o link e inicia o bot, então ninguém cadastra avisos para terceiros.
- **Webhook sem acesso à rede interna:** só `https`, sem redirecionamento, com o IP conferido na hora da conexão.

## Resultado

- **117 testes** (87 unitários e 30 de integração), com **92% de cobertura** de instruções. Um deles derruba a sessão no meio do uso e confere que a requisição seguinte funciona.
- **50 requisições simultâneas** à mesma linha geram 1 consulta à SPTrans e 1 login, conferido em teste.
- **200 clientes ao vivo** na mesma linha receberam todos os eventos em uma execução de 15 segundos.
- Posições em cache: **mediana de 6 ms** (p97,5 de 62 ms) a cerca de 1.150 requisições por segundo, com 20 conexões e nenhum erro.

A contagem de testes é de 29/12/2026. As outras medidas são de 25/12/2026, no modo demo, com cliente, API, PostgreSQL e Redis no mesmo notebook (Core i5-11400H, Windows 11). Servem de referência, não de promessa.

## Limitações

- **Ainda não foi testado com a SPTrans de verdade**, por falta de token. O cliente segue a documentação oficial e foi testado contra um servidor falso. O ponto a conferir primeiro é a relação entre sentido, origem e destino, em `src/clients/conversao.ts`.
- **A imagem Docker e o Compose só rodaram na CI**, em modo demo: a cada push, ela roda os testes com Testcontainers, constrói a imagem, sobe tudo e confere `/saude`. A máquina de desenvolvimento não tem virtualização; nela, os testes de integração usam PostgreSQL e Redis nativos.
- Os fixtures vêm do OpenStreetMap, no formato da Olho Vivo, e não de respostas gravadas. São 226 linhas, não todas as da cidade: entraram as que estão bem mapeadas nos dois sentidos. O código delas (a partir de 90001) é fictício. Detalhes em [fixtures/README.md](fixtures/README.md).
- `/paradas/proximas` só conhece as paradas já consultadas, as das linhas monitoradas e as importadas do GTFS.
- Feriados contam como dias úteis nos intervalos.
- O tempo real se move em linha reta entre duas posições, porque a Olho Vivo não informa o traçado.

## Uso dos dados

O projeto é independente e **não tem vínculo com a SPTrans**.

- **SPTrans:** posições, previsões, linhas e paradas vêm da [API Olho Vivo](https://www.sptrans.com.br/desenvolvedores/api-do-olho-vivo-guia-de-referencia/documentacao-api/). As “Condições de Acesso”, no [formulário de cadastro](https://www.sptrans.com.br/desenvolvedores/cadastro-desenvolvedores/registro-desenvolvedores-pf/), dizem em resumo que os dados são gratuitos e públicos, que não podem ser alugados, sublicenciados nem vendidos, e que a SPTrans não garante que estejam completos, corretos ou sempre disponíveis. Leia o texto original antes de usar: ele vale mais que este resumo, feito em dezembro de 2026.
- **Intervalo entre consultas:** não encontramos um limite publicado. Por cautela, o padrão é uma consulta por linha a cada 30 segundos, e o modo real recusa valores abaixo de 15.
- **OpenStreetMap:** mapa, traçados e paradas do demo são © [colaboradores do OpenStreetMap](https://www.openstreetmap.org/copyright), sob a ODbL. O servidor público de mapas tem uma [política de uso](https://operations.osmfoundation.org/policies/tiles/): para muito tráfego, use outro provedor.

## Estrutura

```
src/
  config/     validação das variáveis de ambiente
  clients/    cliente da Olho Vivo, sessão, disjuntor e simulador
  modules/    linhas, paradas, histórico, alertas e saúde
  realtime/   distribuição por SSE
  workers/    histórico e alertas
  http/       aplicação Fastify, esquemas e erros RFC 7807
  db/         esquema e migrações
  shared/     cache, logs, erros, tempo e geografia
tests/        unitários e de integração
web/          interface de demonstração
fixtures/     dados do modo demo
docker/       Dockerfile
```

## Licença

[MIT](LICENSE). Os dados em `fixtures/` seguem a ODbL, e as fontes em `web/fontes/`, a SIL Open Font License.

---

Feito por **Roberto Belchior** · [Bit & Traço](https://any.bittracos.workers.dev)
