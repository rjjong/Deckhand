# Playgroup met Stef · profiles-v2

De bestaande vriendschappen en sleutels blijven geldig. Deze optionele uitbreiding gebruikt dezelfde ondertekende `POST /federation/v1/players/profile`. Controleer bij elk verzoek de afzender, beide spelers en het geaccepteerde verzoek met dit exacte requestId. Geef 403 bij ontbreken, intrekking of een andere combinatie. Zoeken en openstaande uitnodigingen krijgen geen extra velden.

1. Behoud `friends-v1` en `profiles-v1`. Voeg `profiles-v2` toe aan de capabilities in `GET /federation/v1/info` zodra de nieuwe aanvraag werkt. De hoofdversie in info blijft 1.
2. Alleen als de ontvanger `profiles-v2` aanbiedt, voegt de aanvrager `"version":2` toe aan de ondertekende JSON. Zonder dit veld blijft het antwoord exact het bestaande v1-profiel met handle, name, joined en avatarId.
3. Bij een aanvraag met versie 2 bevat player daarnaast precies de drie velden bannerId, seen en activity. Gebruik null voor niet gedeelde of ontbrekende waarden. Stuur geen eigen bijnamen, zoekopdrachten, e-mailadressen, decknamen of externe foto-URL's.

## Voorbeeld van Remo naar Stef

Gebruik de echte waarden uit de geaccepteerde vriendschap. De ID's en tijdstippen hieronder zijn fictief.

```json
{"actor":"mage-0123456789ab@mtgdeckhand","handle":"0123456789abcdef@deckhand","requestId":"98406a14-2461-4ad0-88c3-fcd52933cee2","version":2}
```

```json
{"player":{"handle":"0123456789abcdef@deckhand","name":"Robin","joined":1704067200000,"avatarId":null,"bannerId":null,"seen":1798156800000,"activity":"trade"}}
```

In de andere richting wisselen actor en handle om. Het requestId blijft gelijk. Het antwoord bevat altijd het profiel van handle.

## Betekenis

- joined is de datum in Unix-milliseconden op middernacht UTC. avatarId en bannerId zijn gekozen Scryfall-printing-UUID's of null.
- seen is het tijdstip van de laatste activiteit van de speler in Unix-milliseconden. Werk het bij vanuit de app op de voorgrond. Het opvragen van een profiel maakt die speler nooit online.
- Een speler is online zolang seen minder dan 120 seconden geleden is. Gebruik null voor activity zodra de activiteit of seen 120 seconden oud is. Gebruik null voor beide als de speler geen status deelt.
- activity is één van `search`, `edit`, `decks`, `collection`, `inspiration`, `trade`, `scan`, `life`, `news`, `group`, `browse` of null. De ontvangende app kiest de zichtbare tekst.
- De server bewaart alleen de huidige status kort in het geheugen. Bij een nieuwe vriendschap begint de status opnieuw. De client verbergt het onlinebolletje als seen ontbreekt.
