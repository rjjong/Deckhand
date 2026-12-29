package com.mtgdeckhand.app

import com.google.gson.Gson
import org.junit.Assert.*
import org.junit.Test

class PlaygroupTest {
    @Test fun collapsingRepliesSkipsDescendantsButKeepsOtherThreads(){
        val posts=Gson().fromJson("""{"comments":[{"id":1},{"id":2,"replyTo":1},{"id":3,"replyTo":2},
            {"id":4,"replyTo":1},{"id":5}]}""",GroupReply::class.java).comments!!
        val lines=posts.threadLines()
        assertEquals(listOf("1","5"),lines.visibleReplies(setOf("1")).map{it.post.id})
        assertEquals(lines,lines.visibleReplies(setOf("2")))
        assertEquals(listOf(3,0,0,0,0),lines.map{it.replyCount})
        assertEquals(listOf("1","1","1","1","5"),lines.map{it.head})
        assertEquals(listOf("4"),lines.filter{it.last}.map{it.post.id})
    }
    @Test fun onlyAvailableFinishWins(){
        assertTrue(requiredFoil(listOf("foil"))==true)
        assertFalse(requiredFoil(listOf("nonfoil"))==true)
        assertNull(requiredFoil(listOf("nonfoil","foil")))
        assertNull(requiredFoil(null))
    }
    @Test fun profileCountAndConnectionStatesAreSeparateFromMyPlaygroup(){
        val payload="""{"friends":[{"name":"Sam","handle":"s","friendCount":2}],
            "connections":[{"handle":"mine","name":"Me","status":"self"},
                {"handle":"other","name":"Alex","status":"available"}]}"""
        val response=Gson().fromJson(payload,GroupReply::class.java)
        assertEquals(2,response.friends!!.single().friendCount)
        assertEquals(listOf("self","available"),response.connections!!.map{it.status})
    }
    @Test fun registrationCountsUnicodeCharacters(){
        assertFalse(validNewPassword("12345678🃏"))
        assertTrue(validNewPassword("123456789🃏"))
        assertTrue(validNewPassword("a".repeat(128)))
        assertFalse(validNewPassword("a".repeat(129)))
    }
    @Test fun profileUsesLatestCommanderInsteadOfLatestCover(){
        val deck=GroupDeck("Modern","one","modern",500L,"cover","friends",null)
        val decks=listOf(deck.copy(edited=100,commanderId="old"),deck,deck.copy(edited=300,commanderId="new"))
        val player=GroupMember("handle","Alex",1000,1,decks)
        assertEquals("custom",player.copy(banner="custom").bannerId())
        assertEquals("new",player.bannerId())
        assertEquals("cover",player.copy(decks=listOf(deck)).bannerId())
        assertNull(player.copy(decks=emptyList()).bannerId())
        assertTrue(player.isOnline(120999))
        assertFalse(player.isOnline(121000))
        assertEquals("01 January 1970",friendDate(1,java.time.ZoneOffset.UTC))
        assertEquals("2 hours ago",lastSeen(1,7200001))
        assertEquals("yesterday",lastSeen(1,86400001))
        assertEquals("4 days ago",lastSeen(1,345600001))
        assertEquals("1 week ago",lastSeen(1,604800001))
    }
    @Test fun threadGuidesAndSpareCopiesSurvivePlaygroupParsing(){
        val payload="""{"comments":[{"id":11,"name":"A","message":"Hello","branches":[],"hasReplies":true},
            {"id":14,"name":"B","message":"Reply","branches":[true,false],"hasReplies":false}],
            "wants":[{"name":"Lotus Petal","qty":2,"available":true},{"name":"Scrying Glass","qty":1}]}"""
        val response=Gson().fromJson(payload,GroupReply::class.java)
        assertTrue(response.comments!!.first().hasReplies)
        assertEquals(listOf(true,false),response.comments.last().branches)
        assertEquals(listOf(true,false),response.wants!!.map{it.available})
    }
    @Test fun profileShowsUsernameAndFallsBackToInvitationHandle() {
        val friend=GroupMember("mage-123","Alex",1,1,emptyList())
        assertEquals("Alex",friend.displayName)
        assertEquals("mage-123",friend.copy(name="").displayName)
    }
    @Test fun badgeCountsOnlyIncomingPendingTradesAlongsideCommentsAndRequests(){
        val payload="""{"pending":1,"notices":[{"deck":"d","name":"Deck","count":2}],
            "events":{"trades":1800000000000},
            "trades":[{"state":"pending","incoming":true},{"state":"pending","incoming":false},
            {"state":"active","incoming":true}]}"""
        val response=Gson().fromJson(payload,GroupReply::class.java)
        assertEquals(" (4)",response.badge())
        assertEquals(1800000000000L,response.events?.get("trades"))
    }
}
