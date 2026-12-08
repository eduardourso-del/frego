# The Consulta is Frego's number

A Consulta is the Cliente asking about her Benefício on a Frego WhatsApp number. That number never speaks first. Earns, Boas-vindas, Lembretes, and campaign notices stay on the Estabelecimento's own number, and Meta bills that number. She learns that Frego number at the till, so those notice templates stay free of a second call to action. The Consulta is not on the Painel.

## Two numbers

```mermaid
flowchart LR
  pdv["Idle PDV: one QR and the number"] --> frego["Frego WhatsApp"]
  cliente["Cliente"] -->|"she messages"| frego
  frego -->|"Consulta reply only"| cliente
  shop["Estabelecimento WhatsApp"] -->|"Earn, Boas-vindas, Lembrete, campanha"| cliente
```

## What a Consulta does

```mermaid
flowchart TD
  msg["She messages Frego"] --> who{"Sender is a Cliente?"}
  who -->|No| stop["One line. Stop."]
  who -->|Yes| n{"Clubes on that number"}
  n -->|None| none["She has no Clube"]
  n -->|One| one["That Clube"]
  n -->|"2 to 10"| tap["Tappable list"]
  n -->|More| text["Every name in text"]
  tap --> pick{"Her next message"}
  text --> pick
  pick -->|One match| one
  pick -->|"None, or more than one"| tap
  pick -->|Asks for the list| tap
  one --> stick["Sticks 24h, until another name, or until she asks for the list"]
  stick --> name["Estabelecimento"]
  name --> held{"Anything to say?"}
  held -->|No| empty["Nothing in this Clube yet"]
  held -->|Yes| bal["Balances she holds"]
  bal --> far["Faltam, by Campanha name, only if she can still get there"]
  far --> premio["Prêmios she can Resgatar, by reward title"]
  premio --> ven["Soonest Vencimento"]
  ven --> app{"A Prêmio is waiting?"}
  empty --> back
  app -->|No| back{"Other Clubes?"}
  app -->|"Yes, she has the app"| open["Open the app"]
  app -->|"Yes, no app"| down["Download, both stores"]
  open --> back
  down --> back
  back -->|Yes| retap["Tap back to the list"]
  back -->|No| done["Done"]
  retap --> done
```

A long reply continues in that same order. A Campanha stays out of Faltam when she is outside its Audiência, when a lifetime cap can never allow another Resgate, or when its dates are closed and she is still short. Cashback names the amount, the Múltiplo when one is set, and that the Balcão Usar it on a compra.

## Infrastructure

Same Meta app, same Cloud Run service, same Neon database. The Frego number is the new piece. Inbound shop messages are stored today and not answered. A Consulta is a session reply on the Frego number. Firebase Auth is not on this path: the WhatsApp sender is matched to the Cliente phone already in Neon. The Painel only connects the shop number. It does not receive the Consulta.

```mermaid
flowchart TB
  subgraph till [Maquininha]
    pdv[PDV]
  end

  subgraph phone [Her phone]
    wa[WhatsApp]
    clienteApp[App Cliente]
  end

  subgraph meta [Meta Cloud API]
    shopNum[Estabelecimento number]
    fregoNum["Frego number (new)"]
  end

  subgraph run [Cloud Run]
    api[frego-api]
    hook["POST /webhooks/meta"]
    notices[Template send]
    reply["Consulta reply (new)"]
  end

  subgraph db [Neon]
    conn[business_whatsapp_connections]
    events[whatsapp_webhook_events]
    wallet[Cliente and wallet]
    tokens[device_tokens]
    stick["Last Clube (new)"]
  end

  subgraph web [Vercel]
    painel[Painel]
  end

  pdv -->|QR opens the chat| wa
  wa -->|her message| fregoNum
  fregoNum --> hook
  hook --> events
  hook --> reply
  reply --> wallet
  reply --> tokens
  reply --> stick
  reply -->|session message| fregoNum
  fregoNum --> wa

  notices --> conn
  notices -->|utility template| shopNum
  shopNum --> wa
  painel -->|embedded signup| conn
  clienteApp -->|saves a device token| tokens
```

## Considered Options

- **She asks on the Estabelecimento's thread.** Rejected: one chat has to see every Clube on her phone, and that thread is one Clube.
- **Frego also sends the notices.** Rejected: a delivered utility message in Brazil is R$ 0,035, so a busy shop's earns can cost more than Starter, and that bill would sit with Frego.
