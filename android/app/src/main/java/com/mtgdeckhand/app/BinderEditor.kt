package com.mtgdeckhand.app

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

private val glyphs=linkedMapOf("multi" to "◈","rC" to "C","rU" to "U","rR" to "R","rM" to "M",
    "Creature" to "♞","Instant" to "ϟ","Sorcery" to "☄","Artifact" to "⚙","Enchantment" to "✧",
    "Planeswalker" to "♛","Battle" to "⚔","Land" to "▲","token" to "◉","foil" to "✦")

internal val raritySymbols=linkedMapOf("Common" to "rC","Uncommon" to "rU","Rare" to "rR","Mythic" to "rM")

@Composable
internal fun BinderIcon(id:String,size:androidx.compose.ui.unit.Dp=18.dp){
    val rarity=raritySymbols.entries.firstOrNull{it.value==id || it.key.equals(id,true)}
    if(rarity!=null){
        val tint=when(rarity.value){
            "rC"->0xff888888
            "rU"->0xffa4c7d7
            "rR"->0xffefc65e
            else->0xffed6827
        }
        Icon(painterResource(R.drawable.rarity),rarity.key,Modifier.size(size*.62f,size*1.35f),tint=androidx.compose.ui.graphics.Color(tint))
    }else if(id.length==1 && id in "WUBRGC")ManaSymbol(id,Modifier.size(size))
    else {
        val image=when(id){
            "Creature"->R.drawable.binder_creature
            "Instant"->R.drawable.binder_instant
            "Sorcery"->R.drawable.binder_sorcery
            "Artifact"->R.drawable.binder_artifact
            "Enchantment"->R.drawable.binder_enchantment
            "Planeswalker"->R.drawable.binder_planeswalker
            "Battle"->R.drawable.binder_battle
            "Land"->R.drawable.binder_land
            "token"->R.drawable.binder_token
            "foil"->R.drawable.binder_foil
            "multi"->R.drawable.binder_multi
            else->return
        }
        Icon(painterResource(image),id,Modifier.size(size),tint=if(id=="multi")androidx.compose.ui.graphics.Color.Unspecified else Gold)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun BinderEditor(binder:Shelf,others:List<Shelf>,close:()->Unit,save:(Shelf)->Unit,delete:()->Unit){
    val original=binder.binderSettings?:BinderSettings(friendsVisible=false)
    var name by remember{mutableStateOf(binder.name)}
    var friendsVisible by remember{mutableStateOf(original.friendsVisible)}
    var icons by remember{mutableStateOf(original.glyphs)}
    val initialView=remember{if(original.view.sort=="added")original.view.copy(sort="name",sortDir="asc") else original.view}
    val initialRules=remember{original.rules.copy(color=expand(original.rules.color))}
    var view by remember{mutableStateOf(initialView)}
    var rules by remember{mutableStateOf(initialRules)}
    var min by remember{mutableStateOf(rules.price?.min?.toString()?:"0")}
    var max by remember{mutableStateOf(rules.price?.max?.toString().orEmpty())}
    var confirm by remember{mutableStateOf(false)}
    val priced=rules.price!=null
    val low=min.replace(',','.').toDoubleOrNull()
    val high=max.replace(',','.').toDoubleOrNull()
    val invalid=priced && (low==null || !low.isFinite() || low<0 ||
        max.isNotBlank() && (high==null || !high.isFinite() || high<=low))
    val updated=rules.copy(price=if(priced)PriceBand(low?:0.0,high) else null)
    val clash=others.firstOrNull{it.id!=binder.id && it.binderSettings?.rules?.clashes(updated)==true}
    val valid=name.isNotBlank() && !invalid && clash==null
    fun commit(visible:Boolean){
        save(binder.copy(name=name.trim(),binderSettings=BinderSettings(icons,view,updated,visible)))
    }
    fun dismiss(){
        val changed=friendsVisible!=original.friendsVisible || name.trim()!=binder.name || icons!=original.glyphs || view!=initialView || updated!=initialRules
        if(valid && changed && binder.name.isNotEmpty())commit(friendsVisible) else close()
    }
    @Composable fun chips(label:String,values:List<String>,selected:List<String>,change:(List<String>)->Unit){
        if(label.isNotBlank())CategoryLabel(label)
        FlowRow(horizontalArrangement=Arrangement.spacedBy(6.dp)){
            for(v in values){
                val on=v in selected
                FilterChip(on,{change(if(on)selected-v else selected+v)},label={
                    if(v.length==1 || v in raritySymbols.values || label=="Rarity")BinderIcon(v)
                    else {
                        if(label.isBlank()){BinderIcon(v);Spacer(Modifier.width(5.dp))}
                        Text(when(v){
                            "rC"->"Common";"rU"->"Uncommon";"rR"->"Rare";"rM"->"Mythic"
                            "multi"->"Multicolor";"nonfoil"->"Non-foil"
                            "2c","3c","4c","5c"->"${v.first()} colors"
                            else->v.replaceFirstChar{it.uppercase()}
                        })
                    }
                },shape=RoundedCornerShape(14.dp))
            }
        }
    }
    DeckhandSheet(onDismissRequest={dismiss()}){
        Surface(Modifier.fillMaxWidth()){
            Column(Modifier.padding(horizontal=8.dp)){
                MobileBar(if(binder.name.isEmpty())"New binder" else "Binder settings",null)
                Column(Modifier.weight(1f,fill=false).verticalScroll(rememberScrollState())){
                    Frame("Visibility"){
                        Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
                            Text("Friends can view this binder",Modifier.weight(1f))
                            CompactSwitch(friendsVisible,{friendsVisible=it})
                        }
                    }
                    OutlinedTextField(name,{name=it.take(99)},Modifier.fillMaxWidth().padding(vertical=8.dp),
                        label={Text("Binder name")},singleLine=true,shape=RoundedCornerShape(14.dp))
                    Frame("Tile icons"){chips("","WUBRGC".map{it.toString()}+glyphs.keys,icons){icons=it}}
                    Frame("Layout"){
                        Choice("Group by",binderGroups.values.toList(),binderGroups[view.group]?:"Type"){label->
                            view=view.copy(group=binderGroups.entries.first{it.value==label}.key)
                        }
                        val orders=mapOf("name" to "Name","mv" to "Mana value","price" to "Price")
                        Choice("Sort by",orders.values.toList(),orders[view.sort]?:"Name"){label->
                            val key=orders.entries.first{it.value==label}.key
                            view=view.copy(sort=key,sortDir=if(key=="price")"desc" else "asc")
                        }
                        Choice("Order",listOf("Ascending","Descending"),if(view.sortDir=="desc")"Descending" else "Ascending"){
                            view=view.copy(sortDir=if(it=="Descending")"desc" else "asc")
                        }
                    }
                    Frame("Auto-fill"){
                        Text("Match any choice within a row and every selected row.",fontSize=13.sp,color=Muted)
                        chips("Rarity",listOf("common","uncommon","rare","mythic"),rules.rarity){rules=rules.copy(rarity=it)}
                        chips("Color",listOf("W","U","B","R","G","C","2c","3c","4c","5c"),rules.color){rules=rules.copy(color=it)}
                        chips("Card type",listOf("Legendary","Creature","Instant","Sorcery","Artifact","Enchantment","Planeswalker","Battle","Land"),rules.type){rules=rules.copy(type=it)}
                        chips("Finish",listOf("foil","nonfoil"),rules.finish){rules=rules.copy(finish=it)}
                        Row(verticalAlignment=Alignment.CenterVertically){
                            Text("Price per card",Modifier.weight(1f))
                            CompactSwitch(priced,{rules=rules.copy(price=if(it)PriceBand() else null)})
                        }
                        if(priced)Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){
                            for(lower in listOf(true,false))OutlinedTextField(if(lower)min else max,
                                {if(lower)min=it else max=it},Modifier.weight(1f),singleLine=true,
                                keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Decimal),
                                label={Text(if(lower)"Over €" else "Up to €")},placeholder={Text(if(lower)"0" else "No limit")})
                        }
                    }
                }
                if(invalid || clash!=null)Text(if(invalid)"Enter a valid price range." else "Price range overlaps ${clash?.name}.",
                    color=MaterialTheme.colorScheme.error)
                else if(updated.active())Text("Rules apply to new and existing cards. Cards that no longer match leave this binder.",
                    color=Muted,fontSize=12.sp,lineHeight=16.sp)
                Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween,verticalAlignment=Alignment.CenterVertically){
                    TextButton(onClick={rules=BinderRules()}){Text("Clear rules")}
                    if(binder.name.isEmpty())Button(colors=goldButtonColors(),enabled=valid,onClick={commit(friendsVisible)}){Text("Create")}
                    else TextButton(onClick={confirm=true},colors=ButtonDefaults.textButtonColors(contentColor=IssueRed)){
                        Icon(painterResource(R.drawable.web_trash),null,Modifier.size(18.dp))
                        Text("Delete binder",Modifier.padding(start=6.dp))
                    }
                }
            }
        }
    }
    if(confirm)SheetDialog(onDismissRequest={confirm=false},title={Text("Delete ${binder.name}?")},
        text={Text("Its cards will move to Unsorted.")},
        confirmButton={TextButton(onClick=delete){Text("Delete",color=IssueRed)}})
}
