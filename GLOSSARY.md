# Blindspot

Blindspot is an in-person blind test game: a host plays music from Spotify, and players in the same room guess what is playing on their phones.

## Language

### People

**Host**:
The person who creates, configures and runs a **Session**. The Host is not a **Player** and may see answers before they are revealed.
_Avoid_: Admin, game master, DJ

**Player**:
A person who joins a **Session** from a **Player Controller** and submits **Guesses**. The **Host** may remove one at any time: their slot, neon color and **Nickname** are free again, and joining again makes them a new Player with no **Points**.
_Avoid_: User, participant, contestant

**Nickname**:
The name a **Player** types to join a **Session**, shown on the **Host Console** and on the **Board** next to the Player's avatar. It is trimmed and 1–16 characters long, and differs from every other Player's Nickname in the Session after **Guess** normalization. A Nickname held by a Player offline for 10 seconds or more can't be joined with, but the **Player Controller** offers to rejoin as that Player, even at the **Results**: their phone may have lost what kept them in. Rejoining keeps their slot, neon color and **Points**, and the phone that held them before no longer does. A Player offline for less still holds their Nickname, so a locked phone can't be taken over.
_Avoid_: Username, handle, display name

### Displays

**Host Console**:
The private display the **Host** uses to create, configure and run a **Session**. Only the Host sees it.
_Avoid_: Admin panel, dashboard

**Board**:
The shared public display everyone in the room watches, typically a TV. It never shows an answer before its **Reveal**.
_Avoid_: Ditto board, dashboard, scoreboard, display board

**Player Controller**:
The display on a **Player**'s own phone, used to join a **Session** and submit **Guesses**.
_Avoid_: Client, remote, buzzer

**Join URL**:
The address a **Player** opens on their phone to reach the **Player Controller**: the laptop's address on the local network. It works from when the **Host** starts the **Session** until its **Results**, but the **Board** shows it as a QR code and as text only between **Rounds**: large before the first **Round**, small at each **Reveal** and after a voided Round.
_Avoid_: Invite link, lobby link

### Play

**Session**:
One game night, from creation by the **Host** until it ends, played by the **Players** who joined it.
_Avoid_: Game, room, lobby, party

**Playlist**:
The tracks the **Host** picks for a **Session**, each played in one **Round**.
_Avoid_: Music source, tracklist, library

**Round**:
One track from the **Playlist** played to the **Players**, who guess it while it plays and see the answer at its **Reveal**. It ends when its time runs out or its track ends, when the **Host** ends it, or as soon as every connected Player taking part in it has submitted or passed both fields of their **Guess**: a Player who joined during it, or has been offline for 10 seconds or more, is not waited for. A Player who has submitted or passed both fields is _done_. A **Session** has at most one Round per track in its **Playlist**: the **Host** may skip a track before it plays, but never the last one before the first Round, or void a Round, which then scores nothing and has no **Reveal**: the **Board** shows only that it was skipped, and the next Round takes its number.
_Avoid_: Turn, question, song

**Guess**:
What a **Player** submits for one field of a **Round**, either the track's title or its artist. It is locked once submitted, and a Player may pass instead. It is judged only at the **Reveal**.
_Avoid_: Answer, response, attempt

**Judgement**:
How a **Guess** is marked at the **Reveal**: right when it matches the track's title, or any one credited artist, as plain strings after **Guess** normalization with a few typos allowed (an answer that normalization empties, such as "!!!", must instead match exactly, bar case, brackets and spacing); wrong otherwise; passed when the **Player** passed the field or made no Guess in it. No display shows one before the Reveal. The **Host** may overrule it with a **Host Call**.
_Avoid_: Verdict, result, grade

**Host Call**:
A **Judgement** the **Host** overruled on the current **Reveal** by tapping the **Guess**, flipping it between right and wrong; tapping it again puts it back. A passed Guess can't be overruled, and a Reveal is locked once the next **Round** starts or the **Results** show. The Round's **Points**, **Speed Bonuses** and **Grades**, and so the **Standings**, are recalculated, and every display tags the Guess "Host call".
_Avoid_: Override, correction, manual judgement

**Draft**:
What a **Player** has typed in one field of a **Round** and not sent yet, kept on the server as they type. When the Round ends, the last Draft of each field the Player has neither sent nor passed is auto-submitted as their **Guess**, timed at the Round's end; an empty Draft submits nothing.
_Avoid_: Pending answer, autosave

**Race**:
What the **Board** shows of the **Guesses** while a **Round** plays: for each **Player**, which fields they have submitted or passed and how long after the Round opened, never what they guessed.
_Avoid_: Submissions, progress, leaderboard

**Reveal**:
The end of a **Round**, when the track and every **Player**'s **Guesses** are shown and scored. Not to be confused with the **Results**, which end the **Session**.
_Avoid_: Result, solution

**Points**:
What a **Player** scores at each **Reveal**: 1 per field whose **Guess** is right, plus a **Speed Bonus**. They add up over the **Session**.
_Avoid_: XP, credits

**Speed Bonus**:
The extra **Points** for the first two right **Guesses** of a field in a **Round**: +2 for the first, +1 for the second. An auto-submitted **Guess** never earns one, nor keeps another from it.
_Avoid_: Time bonus, streak

**Grade**:
The display-only word a **Player**'s **Points** in one **Round** earn: Perfect for 4 or more, Great for 3, Good for 1–2, Missed for 0. It never changes the **Points**.
_Avoid_: Rating, judgement, verdict

**Standings**:
Every **Player** ranked by their **Points** in the **Session** so far, most first. **Players** with as many **Points** share a rank; at the **Results**, time breaks the tie first (see **Results**).
_Avoid_: Leaderboard, scoreboard, ranking

**Results**:
The end of a **Session**, reached only from a **Reveal**, or a voided **Round**, with no Round left to play, when the **Host** clicks _Final results_: the final **Standings**, where **Players** with as many **Points** are ranked by the lowest total time over their right **Guesses**, each timed from when its Round opened and an auto-submitted one counted as the full Round length. **Players** still level share the rank. The **Board** shows the first three ranks as a podium, the **Host Console** lists the final Standings and plays the **Results Theme**, and each **Player Controller** shows the Player's final rank.
_Avoid_: Final scores, game over, leaderboard

### Sound

**Theme**:
The music the **Host Console** plays while no **Round**'s track is playing, chosen by Blindspot and never a track from the **Playlist**. A Theme never counts as a Round. Each Theme has a few tracks, one picked at random for the **Session**. The **Host** may turn every Theme off without muting the tracks. There are three: the **Lobby Theme**, the **Reveal Theme** and the **Results Theme**.
_Avoid_: Jingle, soundtrack, BGM, sound effect, winner sound

**Lobby Theme**:
The **Theme** that loops while **Players** join, before the first **Round**, and fades out as the **Host** starts it.
_Avoid_: Waiting music, intro

**Reveal Theme**:
The **Theme** that loops at each **Reveal**, once the track has stopped, and fades out as the **Host** starts the next **Round**. A voided **Round** has none.
_Avoid_: Reveal sting, jingle, reveal sound

**Results Theme**:
The **Theme** of the **Results**: a drumroll, then a celebration that loops until the **Host** starts a new **Session**.
_Avoid_: Winner sound, fanfare, outro
