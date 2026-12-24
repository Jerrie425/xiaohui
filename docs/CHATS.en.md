# Getting group replies right

[简体中文](./CHATS.md) · [Back to the project](../README.en.md)

## Start with one chat

Try a fictional message in **AI Chat** first. In **Auto-reply**, check the title, group size, input field and latest messages in the separate WeChat window. Turn off **Include visible unanswered text** for a first test if you only want new messages. Authorize each chat separately.

| Group setting | When Xiaohui replies |
| --- | --- |
| Reply to every message | Processes eligible incoming text with a verified source. Consecutive messages from one person can be grouped. |
| Join when relevant | Looks for your name, questions addressed to the group and short follow-ups from the same member. Other participants interrupt the follow-up window. |
| Only when mentioned | Requires a visible @nickname in the text. Proactive messages are off. |

Use your exact group nickname without @. Duplicated names, forwarded text or hidden mentions can confuse the match. Direct chats do not require a nickname.

## Manage memory

- When a chat has saved messages, select **Continue with** or turn memory off before restarting. Turning memory off keeps those messages without reading or updating them. To start over, open **Review previous memory**, choose **Clear memory, keep history** and confirm. This cannot be undone. The original WeChat messages remain intact.
- In Memory, search local messages and filter by topic. The labels are approximate and can miss informal expressions or rhetorical questions. Personal cues in a group draw on the identified sender’s own messages. The recent group conversation still provides shared context. Unknown senders get no personal cues.
- Rate recent replies to adjust length, warmth, directness or follow-up questions. The last 30 ratings stay local and the latest 12 inform the style prompt. Explicit preferences still apply with automatic learning off. Undo up to three changes to ratings or statistics in Memory. Written examples are managed separately.
- **All** makes all saved messages in the chat eligible for retrieval. Each request prioritizes recent and relevant text. Changing the range alone preserves the records.
- Style learning starts off. When enabled, it uses new text attributed to you while the chat is running, plus messages you explicitly select from imports. Only select your own writing. An outgoing bubble alone cannot prove who wrote it.
- The extra learning record keeps fingerprints and statistics for up to 120 samples. It tracks length, punctuation, emoji and expressions from a fixed vocabulary. A summary needs at least three samples. Turn learning off to stop collection and sharing of the summary. Use **Clear statistics** to erase it.
- **Edit example** saves your correction in this chat. Up to 30 pairs are kept. Saving an example sends nothing to WeChat.
- Keep up to 12 notes for the chat or an identified member. A request uses at most six applicable notes, prioritizing the current member. Expired notes are excluded. Check member matches when names change or overlap.
- Your model provider can receive the style summary, applicable notes, examples and selected memory. Exclude credentials and private details. Chats are stored in local SQLite. Preferences and learning statistics use app-local storage and are excluded from backups, as are voice profiles.

## Reply pace and images

Natural pacing leaves a little more time for unfinished messages. Choose a quicker pace for short exchanges, or a longer wait for messages sent in pieces. Smart participation checks for intervening replies. Bursts from different group members stay separate.

Experimental image and sticker recognition starts off and needs Screen Recording permission. It checks only identifiable image areas in visible new messages and is unavailable in mentions-only mode. The image is neither saved nor uploaded. Extracted words and visual labels can enter model context and chat history. Recognition can miss or misread images. Confirm that participants agree before enabling it.

## Send one voice clip

1. Log into WeChat. Set the Mac input to BlackHole 2ch and keep normal output on your speakers or headphones. Grant WeChat microphone access and close other apps using the virtual device.
2. Use **Quick voice** from Home or a voice profile. Search filters the current page. Page through chats or open the chat in WeChat and refresh. Check the name and group size in the detached window.
3. Select a voice and type one line of up to 90 characters. Preview locally or send directly. A preview is held in memory for 90 seconds. Changing the target, line, voice or delivery options invalidates it.
4. Check WeChat for the voice bubble. One selection sends one clip. A draft, changed chat, occupied device or new arrival during synthesis blocks sending. An uncertain result will never trigger an automatic retry or a text fallback. Quick voice leaves your auto-reply settings unchanged.

## Proactive messages and pausing

With memory enabled, choose **Conversation starters** to follow up on plans or share an idea about a hobby. Xiaohui considers up to 80 recent records within the selected memory window. It looks for incoming messages, corrections and a reason to follow up. For example, a future interview invites a question about preparation. A cancellation closes the topic. Undated imports can inform interests, but cannot establish a schedule.

In groups only activities with evidence of shared participation qualify. Topic extraction uses local keyword rules and can miss nuances. An opener includes the chosen excerpt and applicable style examples. It omits the full chat history. In mixed mode you can allow an opener without a suitable topic. Idle follow-ups always need one. Explicit requests for quiet and conversation endings suppress follow-ups.

The daily opener and quiet-time follow-up each run at most once a day from 09:00 to 22:00 on your Mac’s clock. Choose 1, 5, 15, 30 or 60 quiet minutes after recent activity. An unanswered opener gets no follow-up. A closing message or request for space suppresses the current follow-up. An explicitly selected one-time startup opener is attempted immediately.

**Pause all** remembers the chats paused together during this run. Resume rechecks the windows and settings. Individually stopped chats, changed configurations and restarted sessions require fresh confirmation. To continue after closing the main window, enable the menu bar in Settings and keep the separate WeChat windows open.

## Check an uncertain delivery

1. Inspect the outgoing text or voice bubble in WeChat. Xiaohui also checks for late text echoes.
2. Mark it sent or skip the item. Marking a part sent ends any remaining parts of that reply.
3. Resend once only if the message definitely did not go out. The original must still be visible with unchanged memory and an empty input. Check voice bubbles especially carefully.
4. Some temporary model failures get bounded retries. An uncertain WeChat submission is never retried automatically. Other chats can continue.

UI automation depends on the WeChat version, permissions, window state and local devices. An outgoing bubble confirms local submission only. Delivery and read status remain unknown.
