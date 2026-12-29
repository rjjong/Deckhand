import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {failure,uuid} from './federation-transport.mjs';

export const validCommentId = value => typeof value === 'string' && /^[a-zA-Z0-9._:-]{1,64}$/.test(value);
export const validMessage = value => typeof value === 'string' && value.trim().length > 0 &&
  value.length <= 1000 && !/[\x00-\x09\x0b-\x1f\x7f]/.test(value);
export const validArt = value => value === null || (typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value));
export const publicName = value => typeof value === 'string' && value.trim() && Array.from(value).length<=80 && !/[\x00-\x1f\x7f@]/.test(value);
export const validTime = n => Number.isSafeInteger(n) && n>=0 && n<=8640000000000000;
export const fields = (o,...keys) => o && typeof o==='object' && !Array.isArray(o) &&
  Object.keys(o).length===keys.length && keys.every(k=>Object.hasOwn(o,k));

const table = `CREATE TABLE deck_comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  deck TEXT NOT NULL, author TEXT REFERENCES accounts(id) ON DELETE CASCADE,
  message TEXT NOT NULL, posted INTEGER NOT NULL, unread INTEGER NOT NULL,
  public_post INTEGER NOT NULL DEFAULT 0, reply_to INTEGER REFERENCES deck_comments(id) ON DELETE SET NULL,
  edited INTEGER, peer TEXT, peer_name TEXT, peer_avatar TEXT,
  CHECK ((author IS NULL) != (peer IS NULL))
) STRICT;`;

// Preserve existing comment IDs, replies, likes and alerts. An external writer
// has no local account. AUTOINCREMENT prevents an old ID from being reassigned.
export function discussionSchema(db) {
  const columns = db.prepare('PRAGMA table_info(deck_comments)').all().map(row=>row.name);
  if (!columns.length) db.exec(table);
  else if (!columns.includes('peer')) {
    const optional = ['public_post','reply_to','edited'].filter(c=>columns.includes(c));
    const names = ['id','owner','deck','author','message','posted','unread',...optional].join(',');
    db.exec('PRAGMA foreign_keys=OFF; PRAGMA legacy_alter_table=ON;');
    try {
      db.exec(`BEGIN IMMEDIATE;
        ALTER TABLE deck_comments RENAME TO previous_deck_comments;
        ${table}
        INSERT INTO deck_comments(${names}) SELECT ${names} FROM previous_deck_comments;
        DROP TABLE previous_deck_comments;`);
      if (db.prepare('PRAGMA foreign_key_check').get()) throw Error('Comment migration failed integrity check');
      db.exec('COMMIT');
    } catch (e) {
      if(db.isTransaction)db.exec('ROLLBACK');
      throw e;
    } finally { db.exec('PRAGMA legacy_alter_table=OFF; PRAGMA foreign_keys=ON;'); }
  }
}

export function discussionTables(db) {
  db.exec(`
    CREATE INDEX IF NOT EXISTS comments_by_peer ON deck_comments(owner,peer) WHERE peer IS NOT NULL;
    CREATE TABLE IF NOT EXISTS peer_comment_likes(
      comment INTEGER REFERENCES deck_comments(id) ON DELETE CASCADE, peer TEXT, PRIMARY KEY(comment,peer)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS peer_posts(
      receipt TEXT PRIMARY KEY
    ) STRICT;
    CREATE TABLE IF NOT EXISTS peer_event_names(
      token TEXT PRIMARY KEY REFERENCES comment_events(token) ON DELETE CASCADE, peer TEXT, name TEXT
    ) STRICT;
    CREATE TABLE IF NOT EXISTS comment_like_sent(
      comment INTEGER REFERENCES deck_comments(id) ON DELETE CASCADE, actor TEXT, PRIMARY KEY(comment,actor)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS peer_comment_outbox(
      id TEXT PRIMARY KEY, edge TEXT, comment INTEGER REFERENCES deck_comments(id) ON DELETE CASCADE,
      body TEXT, expires INTEGER, due INTEGER, attempts INTEGER DEFAULT 0
    ) STRICT;
    CREATE TABLE IF NOT EXISTS peer_comment_inbox(
      id TEXT PRIMARY KEY, edge TEXT, sequence INTEGER REFERENCES playgroup_inbox(id) ON DELETE SET NULL,
      token TEXT UNIQUE, body TEXT, comment_id TEXT, expires INTEGER
    ) STRICT;
    CREATE TRIGGER IF NOT EXISTS clear_peer_notice_data AFTER UPDATE OF sequence ON peer_comment_inbox
      WHEN NEW.sequence IS NULL BEGIN
        UPDATE peer_comment_inbox SET edge=NULL,token=NULL,body=NULL,comment_id=NULL WHERE id=NEW.id;
      END;
  `);
}

export function discussionCleanup(db) {
  db.exec(`CREATE TRIGGER IF NOT EXISTS erase_peer_discussion AFTER UPDATE OF state ON peer_edges
    WHEN OLD.state='accepted' AND NEW.state='removed'
    BEGIN
      DELETE FROM peer_comment_outbox WHERE edge=NEW.id;
      DELETE FROM playgroup_inbox WHERE id IN (SELECT sequence FROM peer_comment_inbox WHERE edge=NEW.id);
      DELETE FROM comment_alerts WHERE EXISTS (
        SELECT 1 FROM comment_events e JOIN peer_event_names n ON e.token=n.token
        JOIN deck_comments c ON c.id=e.comment JOIN players p ON p.account=c.owner
        WHERE n.peer=NEW.peer AND p.handle||'@mtgdeckhand'=NEW.home
          AND e.recipient=comment_alerts.recipient AND e.comment=comment_alerts.comment)
        AND NOT EXISTS (SELECT 1 FROM comment_events e LEFT JOIN peer_event_names n ON e.token=n.token
          WHERE e.recipient=comment_alerts.recipient AND e.comment=comment_alerts.comment AND n.peer IS NOT NEW.peer);
      DELETE FROM comment_events WHERE token IN (SELECT token FROM peer_event_names WHERE peer=NEW.peer)
        AND comment IN (SELECT id FROM deck_comments WHERE owner=(SELECT account FROM players WHERE handle||'@mtgdeckhand'=NEW.home));
      DELETE FROM peer_comment_likes WHERE peer=NEW.peer AND comment IN
        (SELECT id FROM deck_comments WHERE owner=(SELECT account FROM players WHERE handle||'@mtgdeckhand'=NEW.home));
      DELETE FROM comment_like_sent WHERE actor=NEW.peer AND comment IN
        (SELECT id FROM deck_comments WHERE owner=(SELECT account FROM players WHERE handle||'@mtgdeckhand'=NEW.home));
      DELETE FROM deck_comments WHERE peer=NEW.peer AND owner=(SELECT account FROM players WHERE handle||'@mtgdeckhand'=NEW.home);
    END;`);
}

const week=7*86400000;
export function peerAlerts(db,id,since,token) {
  return db.prepare(`SELECT n.token,n.body,b.kind AS action,b.stamp,b.deck,b.peer AS handle,
    n.edge AS requestId,n.comment_id AS comment,0 AS posted
    FROM peer_comment_inbox n JOIN playgroup_inbox b ON b.id=n.sequence
    WHERE b.recipient=? AND b.stamp>? AND (?='' OR n.token=?) ORDER BY b.stamp DESC LIMIT 100`)
    .all(id,since,token,token);
}

export function receiveNotice(db,target,d,push) {
  if (!fields(d,'actor','handle','requestId','noticeId','kind','name','deckId','deckName','commentId') ||
      typeof d.noticeId!=='string' || !uuid.test(d.noticeId) || !['reply','like'].includes(d.kind) ||
      !publicName(d.name) || !validCommentId(d.commentId) ||
      !(d.deckName===null || (typeof d.deckName==='string' && d.deckName.length && d.deckName.length<=250)))
    throw failure(400);
  const receipt={noticeId:d.noticeId};
  if(db.prepare('SELECT 1 FROM peer_comment_inbox WHERE id=?').get(d.noticeId))return receipt;
  const token=randomBytes(12).toString('hex');
  const body=d.name+(d.kind==='reply'?' replied to your comment on ':' liked your comment on ')+(d.deckName || 'a deck');
  const {stamp}=db.prepare(`INSERT INTO social_events VALUES(?,'comments',?) ON CONFLICT(recipient,kind)
    DO UPDATE SET stamp=max(stamp+1,excluded.stamp) RETURNING stamp`).get(target.id,Date.now());
  const {lastInsertRowid}=db.prepare('INSERT INTO playgroup_inbox(recipient,peer,kind,stamp,deck) VALUES(?,?,?,?,?)')
    .run(target.id,d.actor,d.kind,stamp,d.deckId);
  db.prepare('INSERT INTO peer_comment_inbox VALUES(?,?,?,?,?,?,?)')
    .run(d.noticeId,d.requestId,lastInsertRowid,token,body,d.commentId,Date.now()+week);
  push(target.id,'comments',{token,body});
  return receipt;
}

export function queueNotice(db, owner, deck, peer, name, comment, kind) {
  const edge=db.prepare(`SELECT e.* FROM peer_edges e JOIN players p ON p.handle||'@mtgdeckhand'=e.home
    WHERE p.account=? AND e.peer=? AND e.state='accepted'`).get(owner.id,peer);
  if(!edge)return;
  const noticeId=randomUUID();
  const data={actor:edge.home,handle:peer,requestId:edge.id,noticeId,kind,name:publicName(name)?name:'Player',
    deckId:deck.key,deckName:String(deck.name || '').slice(0,250)||null,commentId:String(comment)};
  db.prepare('INSERT INTO peer_comment_outbox(id,edge,comment,body,expires,due) VALUES(?,?,?,?,?,0)')
    .run(noticeId,edge.id,comment,JSON.stringify(data),Date.now()+week);
}

export function noticeWorker(db,wire) {
  const busy=new Set();
  let stopped=false;
  async function send(row) {
    if(busy.has(row.id))return;
    busy.add(row.id);
    let done=false;
    try {
      const caps=await wire.capabilities();
      if(stopped)return;
      if(caps && !supportsComments(caps))done=true;
      else if(caps) {
        const live=db.prepare(`SELECT 1 FROM peer_comment_outbox n JOIN deck_comments c ON c.id=n.comment
          JOIN accounts a ON a.id=c.owner JOIN sync_records s ON s.code_hash=a.sync_space AND s.record_key=c.deck
          JOIN peer_edges e ON e.id=n.edge WHERE n.id=? AND e.state='accepted'
          AND json_extract(s.value,'$.shareType') IN ('friends','public')`).get(row.id);
        done=!live || (await wire.call('/players/comment-notice',JSON.parse(row.body))).noticeId===row.id;
      }
    } catch(e) { done=[400,403,404].includes(e.status); }
    finally {busy.delete(row.id);}
    if(stopped)return;
    if(done)db.prepare('DELETE FROM peer_comment_outbox WHERE id=?').run(row.id);
    else db.prepare('UPDATE peer_comment_outbox SET attempts=attempts+1,due=? WHERE id=?')
      .run(Date.now()+Math.min(3600000,5000*2**Math.min(row.attempts,10)),row.id);
  }
  return {
    stop(){stopped=true},
    flush(){
      db.prepare('DELETE FROM peer_comment_inbox WHERE sequence IS NULL AND expires<=?').run(Date.now());
      db.prepare('DELETE FROM peer_comment_outbox WHERE expires<=?').run(Date.now());
      for(const row of db.prepare('SELECT * FROM peer_comment_outbox WHERE due<=? ORDER BY due LIMIT 8').all(Date.now()))
        send(row).catch(()=>console.warn('Comment notice delivery failed'));
    }
  };
}
export const supportsComments = caps => ['friends-v1','decks-v1','comments-v1'].every(c=>caps.includes(c));

export function checkMutation(d, publication = false) {
  const base=publication ? ['actor','publicId','op'] : ['actor','handle','requestId','deckId','op'];
  if(d.op==='post'){
    if(!fields(d,...base,'postId','name','avatarId','message','replyTo') ||
      typeof d.postId!=='string' || !uuid.test(d.postId) || !publicName(d.name) || !validArt(d.avatarId) ||
      !(d.replyTo===null || validCommentId(d.replyTo)))throw failure(400);
  }else if(!['edit','delete','like','unlike'].includes(d.op) || !validCommentId(d.commentId) ||
    !fields(d,...base,'commentId',...(d.op==='edit'?['message']:[])))throw failure(400);
  if(['post','edit'].includes(d.op) && !validMessage(d.message))throw failure(400);
}

function listComments(db,owner,d) {
  return {comments:db.prepare(`SELECT c.id,c.peer,c.author,c.peer_name,c.peer_avatar,c.message,c.posted,c.edited,c.reply_to,
    a.username,pr.avatar,
    (SELECT count(*) FROM comment_likes l WHERE l.comment=c.id)+
    (SELECT count(*) FROM peer_comment_likes l WHERE l.comment=c.id) AS likes,
    EXISTS(SELECT 1 FROM peer_comment_likes l WHERE l.comment=c.id AND l.peer=?) AS liked
    FROM deck_comments c LEFT JOIN accounts a ON c.author=a.id
    LEFT JOIN player_profiles pr ON pr.account=a.id
    WHERE c.owner=? AND c.deck=? ORDER BY c.id DESC LIMIT 100`).all(d.actor,owner.id,d.deckId).map(c=>{
      const name=c.peer_name || c.username;
      const avatar=c.peer_avatar || c.avatar;
      return {id:String(c.id),name:publicName(name)?name:'Player',avatarId:avatar && validArt(avatar)?avatar.toLowerCase():null,
        byOwner:c.author===owner.id,mine:c.peer===d.actor,message:c.message,createdAt:c.posted,editedAt:c.edited,
        replyTo:c.reply_to===null?null:String(c.reply_to),likes:c.likes,liked:!!c.liked};
    })};
}

export function firstLike(db,comment,actor) {
  return db.prepare('INSERT OR IGNORE INTO comment_like_sent VALUES(?,?)').run(comment,actor).changes;
}

export function receiveComments(db,owner,edge,d,notify) {
  const deck=db.prepare(`SELECT json_extract(value,'$.name') AS name,record_key AS key FROM sync_records
    WHERE code_hash=? AND record_key=? AND record_key GLOB 'deck:*'
      AND json_extract(value,'$.shareType') IN ('friends','public')`).get(owner.sync_space,d.deckId);
  if(!deck)throw failure(404);
  const lookup=id=>db.prepare('SELECT * FROM deck_comments WHERE owner=? AND deck=? AND CAST(id AS TEXT)=?')
    .get(owner.id,d.deckId,id);
  const sender=d.name || (publicName(edge.name)?edge.name:'Deckhand player');
  function alert(parent,id,action){
    if(parent.peer){
      if(parent.peer!==d.actor)queueNotice(db,owner,deck,parent.peer,sender,id,action);
    }else notify(parent.author,id,action,false,d.actor,sender);
  }
  if(d.op==='post'){
    // Keep retries idempotent even after deletion without retaining the author or message.
    const receipt=createHash('sha256').update(d.actor+'|'+d.postId).digest('hex');
    if(!db.prepare('SELECT 1 FROM peer_posts WHERE receipt=?').get(receipt)){
      const parent=d.replyTo===null ? null : lookup(d.replyTo);
      if(d.replyTo!==null && !parent)throw failure(400);
      db.prepare('INSERT INTO peer_posts VALUES(?)').run(receipt);
      const {lastInsertRowid:id}=db.prepare(`INSERT INTO deck_comments
        (owner,deck,peer,peer_name,peer_avatar,message,posted,unread,reply_to)
        VALUES(?,?,?,?,?,?,?,1,?)`).run(owner.id,d.deckId,d.actor,d.name,d.avatarId,d.message.trim(),Date.now(),parent?.id??null);
      notify(owner.id,id,parent?.author===owner.id?'reply':'comment',true,d.actor,d.name);
      if(parent && parent.author!==owner.id)alert(parent,id,'reply');
    }
  }else if(d.op){
    const c=lookup(d.commentId);
    if(!c && d.op==='delete')return listComments(db,owner,d);
    if(!c || (['edit','delete'].includes(d.op) && c.peer!==d.actor))throw failure(404);
    if(d.op==='edit')db.prepare('UPDATE deck_comments SET message=?,edited=? WHERE id=?').run(d.message.trim(),Date.now(),c.id);
    else if(d.op==='delete')db.prepare('DELETE FROM deck_comments WHERE id=?').run(c.id);
    else {
      if(c.peer===d.actor)throw failure(400);
      if(d.op==='like'){
        db.prepare('INSERT OR IGNORE INTO peer_comment_likes VALUES(?,?)').run(c.id,d.actor);
        if(firstLike(db,c.id,d.actor))alert(c,c.id,'like');
      }else db.prepare('DELETE FROM peer_comment_likes WHERE comment=? AND peer=?').run(c.id,d.actor);
    }
  }
  return listComments(db,owner,d);
}

export function peerComments(result) {
  if(!fields(result,'comments') || !Array.isArray(result.comments) || result.comments.length>100)throw failure(502);
  const byId=new Map();
  const comments=result.comments.map(c=>{
    if(!fields(c,'id','name','avatarId','byOwner','mine','message','createdAt','editedAt','replyTo','likes','liked') ||
       !validCommentId(c.id) || byId.has(c.id) || !publicName(c.name) || !validArt(c.avatarId) ||
       ![c.byOwner,c.mine,c.liked].every(b=>typeof b==='boolean') || !Number.isSafeInteger(c.likes) || c.likes<0 ||
       typeof c.message!=='string' || !c.message.length || c.message.length>1200 ||
       !validTime(c.createdAt) || (c.editedAt!==null && !validTime(c.editedAt)) ||
       (c.replyTo!==null && !validCommentId(c.replyTo)))throw failure(502);
    byId.set(c.id,c);
    const id=c.avatarId;
    return {id:c.id,name:c.name,avatar:id?'https://cards.scryfall.io/art_crop/front/'+id[0]+'/'+id[1]+'/'+id+'.jpg':null,
      mine:c.mine,canDelete:c.mine,message:c.message,posted:c.createdAt,edited:c.editedAt,replyTo:c.replyTo,likes:c.likes,liked:c.liked};
  });
  for (const c of comments) {
    const parent=byId.get(c.replyTo);
    if(!parent){c.replyTo=null;continue;}
    const seen=new Set([c.id]);
    for(let p=parent;p;p=byId.get(p.replyTo)){
      if(seen.has(p.id))throw failure(502);
      seen.add(p.id);
    }
    c.replyName=parent.name;
    c.replyMessage=parent.message.slice(0,160);
  }
  return comments;
}
