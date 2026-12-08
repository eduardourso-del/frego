# Frego

The Clube, at the till and in the Cliente's pocket. The phone number is the Cliente's account.

## Language

**Estabelecimento**:
The business a Cliente visits.
_Avoid_: shop, store, loja, business, casa

**Cadastro**:
The owner's request to open an Estabelecimento. It is not reviewed until the owner confirms the e-mail. An operator then approves or refuses it.
_Avoid_: signup, registro, lead, conta

**Tipo**:
The kind of an Estabelecimento: Padaria, Café, Restaurante, Pizzaria, Hamburgueria, Lanchonete, Açaí, Bar, Sorveteria, Doceria, Salão, Barbearia, Varejo, Farmácia, Pet, Academia, or Outros.
_Avoid_: categoria, grupo, Alimentação, Beleza, Comércio, Serviços

**Unidade**:
An address where an Estabelecimento operates. Exploração lists it for its own city, and for another city when the address is within 15 km of that city's center.
_Avoid_: loja, filial, location

**Fuso**:
The civil timezone of an Estabelecimento, taken from the UF of the address where it operates. The Painel's day follows that Fuso, as do a Campanha de check-in's day and its Resgatar cap.
_Avoid_: browser timezone, UTC, fuso do usuário

**Plano**:
The monthly subscription an Estabelecimento holds. The three Planos are Starter, Growth, and Enterprise. The days before the first charge are not a Plano.
_Avoid_: tier, package, assinatura (the brand mark is already called that)

**Cortesia**:
A Plano a Frego operator sets on an Estabelecimento with no charge. It does not expire on its own.
_Avoid_: grant, comp, free plan, trial

**Membro**:
A person identified by e-mail on the Equipe of an Estabelecimento. Not a Cliente.
_Avoid_: conta, account, user, funcionário

**Equipe**:
The Membros of one Estabelecimento.
_Avoid_: team, staff, contas, users

**Dono**:
The one Membro the Cadastro creates. That place is not granted again.
_Avoid_: owner, admin, gerente

**Balcão**:
A Membro the Dono adds. The till page on the Painel has the same name.
_Avoid_: employee, caixa, operador, gerente

**Aguardando**:
The condition of a Membro who has not set a password. They cannot sign in.
_Avoid_: pending, convite, invite

**Desativado**:
The condition of a Membro the Dono has turned off at this Estabelecimento. They cannot sign in here. The till's record of them remains.
_Avoid_: disabled, inactive, bloqueado, excluído

**Painel**:
The Estabelecimento's web pages for the Equipe. The day there follows the Fuso.
_Avoid_: dashboard, admin, backoffice

**PDV**:
The till app for a Membro.
_Avoid_: Painel, caixa

**Cliente**:
The person identified by a phone number. That number is the account. A Membro may correct the display name. An unclaimed registration — no app, and only this Estabelecimento — may be moved onto the right number so the Benefício follows. A Cliente who already uses the app, or who belongs to another Estabelecimento, keeps her number.
_Avoid_: client, user, consumer, customer

**Clube**:
The program a Cliente belongs to at one Estabelecimento.
_Avoid_: fidelidade, loyalty, programa de fidelidade, Membro

**Benefício**:
What the Clube puts in the Cliente's wallet: carimbos, pontos, cashback, or a Prêmio.
_Avoid_: fidelidade

**Campanha**:
A program an Estabelecimento defines that may entitle a Prêmio. Kinds: stamps, spend, birthday, cashback, Promoção, check-in.
_Avoid_: offer, promotion (as the name for every Campanha)

**Carimbo**:
A unit a Cliente holds at one Estabelecimento toward stamp Campanhas.
_Avoid_: stamp, ponto, punch

**Cartela**:
The carimbos that belong to one stamp Campanha and can Resgatar only that Campanha's Prêmio. A stamp Campanha without a Cartela spends the Estabelecimento's shared carimbos.
_Avoid_: card, cartão, punch card, pool

**Promoção**:
A Campanha whose Prêmio is entitled by Audiência, the Estabelecimento calendar, and a Resgatar frequency cap — not by stamps or points.
_Avoid_: offer, gift, brinde, perk

**Check-in**:
A Cliente's presence at one Estabelecimento, recorded by her scan of that Campanha's QR, at most one a civil day in the Fuso, and removing it does not free that day. It lasts until that Campanha is archived or a Membro removes one that Resgatar has not consumed, and the first scan there opens her Clube.
_Avoid_: visita, presença, carimbo, código

**Campanha de check-in**:
A Campanha whose Prêmio is entitled by Check-ins through one QR, with no Audiência and no calendar. One Resgatar consumes the Check-ins that entitled it and leaves any further ones; only one is active at an Estabelecimento, and once it has been active the Prêmio and that number stay fixed.
_Avoid_: campanha de visitas, visita

**Janela**:
The span in which a birthday Campanha may be Resgatada, taken from the Cliente's birthday. Either that birthday's calendar month, or a number of days that begin on the birthday.
_Avoid_: promo calendar, shop calendar, validade

**Audiência**:
A saved set of Clientes. A Campanha other than a Campanha de check-in, or a Pesquisa, can be limited to one. With none set, every Cliente qualifies.
_Avoid_: segment, list, filter, audience

**Prêmio**:
The in-store reward a Cliente is entitled to collect.
_Avoid_: gift, reward, coupon

**Voucher**:
The delivery token created when the Cliente Resgata a Prêmio. It is not a second currency and not a new identifier.
_Avoid_: coupon, ticket, QR voucher

**Código**:
The identifier of a Voucher (`XXX-XXX`). A scannable image of that identifier is the same Código, not a second token. The UI may say QR for that image; QR is not a second identifier and not a kind of Voucher.
_Avoid_: QR (as the name of the token), barcode, voucher ID, PIN, QR voucher

**Resgatar**:
The Cliente action that creates a Voucher and consumes the wallet entitlement. A carimbo Campanha or a Campanha de check-in may cap how often one Cliente can Resgatar; on a Campanha de check-in the cap follows the Fuso, and a scan is not a Check-in once that cap can never allow another.
_Avoid_: generate, issue, claim, unlock

**Confirmar**:
The staff action that marks a Voucher as delivered at the till.
_Avoid_: fulfill, redeem (staff), use, Usar (UI label on the typed/scanned path)

**Usar**:
The staff action that takes cashback off a compra at the till. When a Múltiplo is set, the compra must cover that many times the cashback taken; the new cashback is a percent of what remains, and the Estabelecimento's own caixa charges that remainder.
_Avoid_: resgatar, confirmar, voucher

**Múltiplo**:
A whole number, from 2 up, on the Estabelecimento. The compra must be at least that many times the cashback Usado. With none set, Usar can take up to the compra.
_Avoid_: compra mínima, teto, fator

**Validade**:
The days after an earn that carimbos, pontos, or cashback last at one Estabelecimento. Each of the three has its own. With none set, that wallet does not expire.
_Avoid_: antecedência, janela, ttl

**Vencimento**:
The last day carimbos, pontos, or cashback from one earn can still be used.
_Avoid_: validade, expiração

**Lembrete**:
A notice a Cliente receives that her carimbos, pontos, or cashback are near vencimento, or that a Promoção is near its end. The Estabelecimento's WhatsApp and push carry the same Lembrete.
_Avoid_: notificação, aviso, alerta, convite

**Boas-vindas**:
The notice a Cliente receives when her Clube at an Estabelecimento begins. The Estabelecimento's WhatsApp carries it. Push carries it when she already has the app.
_Avoid_: cadastro, welcome, notificação de cadastro

**Consulta**:
The Cliente asking Frego, on Frego's WhatsApp, about her Benefício at one Clube.
_Avoid_: chat, bot, inbox, support

**Entrada**:
The notice a Cliente receives when an Estabelecimento is first listed in Exploração for her Cidade. Push carries it. A Clube she already holds there is not an Entrada.
_Avoid_: loja nova, novidade, notificação

**Antecedência**:
How far ahead of vencimento an Estabelecimento sends the Lembrete for carimbos, pontos, and cashback. One day count on the Estabelecimento, and a switch. Turned off, that Lembrete does not go out.
_Avoid_: validade, janela

**Pesquisa**:
The questions an Estabelecimento asks a Cliente: up to five polegar questions and one optional note.
_Avoid_: survey, research, campanha, NPS

**Convite**:
The open offer for one Cliente to answer a Pesquisa, tied to her latest qualifying earn. A Check-in does not open one.
_Avoid_: invite, link, notification, survey

**Polegar**:
A Pesquisa question the Cliente answers up or down.
_Avoid_: thumbs, rating, star, NPS

**Resposta**:
A Cliente's finished Pesquisa: every Polegar answered, note optional.
_Avoid_: reply, submission, response

**Bônus**:
The wallet credit an Estabelecimento sets on a Pesquisa. One wallet: a fixed number of carimbos on the shared pile or one Cartela, a fixed number of pontos, a fixed cashback amount, or a double of the pontos or cashback on that earn. It is offered only on an earn that credited that same wallet. With none set, any qualifying earn can open a Convite.
_Avoid_: prêmio, reward, voucher

**Favorito**:
A Cliente's mark on an Estabelecimento so she can find it again. It is not a Clube, and only she can see it. The same mark shows on the Clube list and in Exploração.
_Avoid_: seguir, membership, clube

## Exploração

**Cidade**:
The city and UF where the Cliente lives, kept on her profile. Only she sets it, by name or from her location when she allows it. It does not have to be a city with a Visível Estabelecimento. Her location is not read unless she allows it.
_Avoid_: endereço

**Exploração**:
The city and UF a Cliente is browsing, the Visível Estabelecimentos in that city or within 15 km of its center (including ones where she already has a Clube), and the Campanhas that apply at those unidades. It starts as her Cidade until she picks another city to browse. That choice is remembered and is not her Cidade.
_Avoid_: lojas, descoberta, catálogo

**Distância**:
How far a unidade is from the Cliente when she allows her location. Otherwise, how far it is from the center of the city she is browsing. A unidade in the browsed city has no Distância unless her location is the origin.
_Avoid_: raio

**Visível**:
An Estabelecimento an operator has chosen to include in Exploração. It stays out until that choice is made. The public page is not Exploração.
_Avoid_: ativo, publicado, suspenso, status

**Relevância**:
The order of Tipos, Estabelecimentos, and Campanhas in one Cliente's Exploração. Her Resgatar and her Favoritos change it, and she is not shown a number.
_Avoid_: score, ranking, algoritmo, nota
