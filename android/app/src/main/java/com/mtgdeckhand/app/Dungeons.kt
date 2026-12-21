package com.mtgdeckhand.app

// Paths mirror src/pages/life/model.js.
val dungeons=linkedMapOf(
    "Lost Mine of Phandelver" to linkedMapOf(
        "Cave Entrance" to listOf<String>("Goblin Lair","Mine Tunnels"),
        "Goblin Lair" to listOf<String>("Storeroom","Dark Pool"),
        "Mine Tunnels" to listOf<String>("Dark Pool","Fungi Cavern"),
        "Storeroom" to listOf<String>("Temple of Dumathoin"),
        "Dark Pool" to listOf<String>("Temple of Dumathoin"),
        "Fungi Cavern" to listOf<String>("Temple of Dumathoin"),
        "Temple of Dumathoin" to listOf<String>(),
    ),
    "Tomb of Annihilation" to linkedMapOf(
        "Trapped Entry" to listOf<String>("Veils of Fear","Oubliette"),
        "Veils of Fear" to listOf<String>("Sandfall Cell"),
        "Oubliette" to listOf<String>("Cradle of the Death God"),
        "Sandfall Cell" to listOf<String>("Cradle of the Death God"),
        "Cradle of the Death God" to listOf<String>(),
    ),
    "Dungeon of the Mad Mage" to linkedMapOf(
        "Yawning Portal" to listOf<String>("Dungeon Level"),
        "Dungeon Level" to listOf<String>("Goblin Bazaar","Twisted Caverns"),
        "Goblin Bazaar" to listOf<String>("Lost Level"),
        "Twisted Caverns" to listOf<String>("Lost Level"),
        "Lost Level" to listOf<String>("Runestone Caverns","Muiral's Graveyard"),
        "Runestone Caverns" to listOf<String>("Deep Mines"),
        "Muiral's Graveyard" to listOf<String>("Deep Mines"),
        "Deep Mines" to listOf<String>("Mad Wizard's Lair"),
        "Mad Wizard's Lair" to listOf<String>(),
    ),
    "Undercity" to linkedMapOf(
        "Secret Entrance" to listOf<String>("Forge","Lost Well"),
        "Forge" to listOf<String>("Trap!","Arena"),
        "Lost Well" to listOf<String>("Arena","Stash"),
        "Trap!" to listOf<String>("Archives"),
        "Arena" to listOf<String>("Archives","Catacombs"),
        "Stash" to listOf<String>("Catacombs"),
        "Archives" to listOf<String>("Throne of the Dead Three"),
        "Catacombs" to listOf<String>("Throne of the Dead Three"),
        "Throne of the Dead Three" to listOf<String>(),
    ),
)
