import ProfileAvatar from './ProfileAvatar';
import MentionText from './MentionText';
import MentionTextarea from './MentionTextarea';
import RoleBadges from './RoleBadges';
import { Link } from 'react-router-dom';
import { useState } from 'react';
import { supabase } from "../lib/supabase";

function formatTimeAgo(value) {
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) return '';

  const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (seconds < 60) return 'just now';

  const units = [
    ['year', 31536000],
    ['month', 2592000],
    ['day', 86400],
    ['hour', 3600],
    ['minute', 60],
  ];

  for (const [unit, duration] of units) {
    const count = Math.floor(seconds / duration);
    if (count >= 1) return `${count} ${unit}${count === 1 ? '' : 's'} ago`;
  }

  return 'just now';
}

function PinIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16">
      <path d="M5 2h6v1l-1 1v3l2 2v1H9v4l-1 1-1-1v-4H4V9l2-2V4L5 3V2Z" />
    </svg>
  );
}
//Wrap the text between two symbols and this parses it for formatting.
//Does not support nested formatting, but does support escaping with a backslash.
function parseFormatting(text) {
  //All the different text formatting symbols and their corresponding HTML tags.
  let delineations = {
    '*': 'strong',
    '_': 'em',
    '`': 'code',
    '~': 's',
    '|': 'span'
  }

  //Split string into fragments with tags.
  let fragments = [];
  let lastIndex = 0;

  for(let index = 0; index < text.length; index++) {
    let char = text[index];
    //If we have a backslash, remove it, and then ignore following character.
    if(char === '\\'){
      text = text.slice(0, index) + text.slice(index + 1);
      continue;  
    }
    if(delineations[char]) {
      fragments.push(text.substring(lastIndex, index));
      lastIndex = index;

      //Find where the next instance of the char is.
      let endIndex = text.indexOf(char, index + 1);
      if(endIndex !== -1) {
        let innerText = text.substring(index + 1, endIndex);
        let TagName = delineations[char];
        fragments.push( <TagName key = {index} className = {`${char==='|' ? 'spoiler' : ''}`}>{innerText}</TagName> );
        index = endIndex;
        lastIndex = index + 1;
      }
    }
  }
  fragments.push(text.substring(lastIndex, text.length));
  return fragments;
}

export default function Comment({
  currentProfile,
  profile,
  userInfoCache,
  comment,
  isForm,
  form: { formPrompt, formAriaLabel, formId, formPlaceholder, onSubmit, onCancel, onTextChange, text, submitting } = {},
  edit: { onEdit, showEdit, onEditSubmit, onEditTextChange, onEditCancel, submittingEdit, editingCommentId, editingCommentText } = {},
  delete: { onDelete, showDelete, deletingCommentId } = {},
  pin: { onTogglePin, showPin, pendingPinId } = {},
  vote: { onVote, vote, pendingVoteId, voteCount } = {},
  reply: { onReply, rootComment, level, repliesExpanded, setRepliesExpanded } = {},
}) {
  const [pinMenuOpen, setPinMenuOpen] = useState(false);
  
  // Updating `updateTrigger` forces the author info to update.
  // Technically we could update the userInfoCache, but that would
  // rerender the entire discussion forums, which is super undesirable.
  const [updateTrigger, setUpdateTrigger] = useState(0);
  const forceUpdate = () => setUpdateTrigger(val => val + 1);

  function loadData() {
    if (!(comment.author_id in userInfoCache)) {
      userInfoCache[comment.author_id] = null;
      Promise.all([
        supabase.from('profiles')
          .select('id,username,bio,project_moderators(role)')
          .eq('id', comment.author_id)
          .maybeSingle(),
        supabase.rpc('get_profile_subscription', { profile_id: comment.author_id })
      ]).then(([generalInfo, subInfo]) => {
        if (generalInfo.error || subInfo.error) {
          userInfoCache[comment.author_id] = { error: true };
          forceUpdate();
          return;
        }
        userInfoCache[comment.author_id] = {
          username: generalInfo.data.username,
          bio: generalInfo.data.bio,
          isSubscribed: subInfo.data.is_subscribed,
          subscriberCount: subInfo.data.subscriber_count,
        };
        forceUpdate();
      }).catch(() => {
        userInfoCache[comment.author_id] = { error: true };
        forceUpdate();
      });
    } else {
      forceUpdate();
    }
  }

  function reloadData() {
    delete userInfoCache[comment.author_id];
    forceUpdate();
    loadData();
  }

  return (
    <div className="comment">
      <div className="comment-author-info-wrapper">
        <div className="comment-author-info">
          { void updateTrigger /* This is why updateTrigger forces an update */ }
          {userInfoCache[comment.author_id] ? (
            userInfoCache[comment.author_id].error ? (
              <>
                <div className="comment-author-info-text">
                  <span className="discussion-error">There was an error loading profile data.</span><br />
                  <button className="button-primary" onClick={reloadData}>Try again</button>
                </div>
              </>
            ) : (
              <>
                <ProfileAvatar
                  avatarUrl={profile?.avatar_url}
                  size="medium"
                  isLink
                  profileId={comment.author_id}
                />
                <div className="comment-author-info-text">
                  <Link to={`/profile/${comment.author_id}`}>
                    {userInfoCache[comment.author_id].username}
                    <RoleBadges roles={profile?.project_moderators} />
                  </Link>
                  <p>{userInfoCache[comment.author_id].bio}</p>
                  <strong>{userInfoCache[comment.author_id].subscriberCount} {
                    userInfoCache[comment.author_id].subscriberCount === 1 ? "Subscriber" : "Subscribers"
                  }</strong>
                </div>
              </>
            )
          ) : (<div className="comment-author-info-text">Loading info...</div>)}
        </div>
      </div>
      <div
        onMouseEnter={loadData}
        className="comment-avatar"
      >
        <ProfileAvatar
          avatarUrl={profile?.avatar_url}
          size="comment"
          isLink
          profileId={comment.author_id}
        />
      </div>
      <div className="comment-contents">
        <header className="comment-header">
          {!isForm && (
            <div className="comment-info">
              <Link to={`/profile/${comment.author_id}`}>
                {profile?.username || 'Member'}
                <RoleBadges roles={profile?.project_moderators} />
              </Link>
              {comment.is_pinned && (
                <span className="comment-pinned">
                  <PinIcon />
                  Pinned by creator
                </span>
              )}
              <time dateTime={comment.created_at}>{formatTimeAgo(comment.created_at)}</time>
            </div>
          )}
          {!isForm && (
            <div className="comment-actions">
              {showEdit && (
                <button
                  className="comment-action"
                  type="button"
                  onClick={() => onEdit(comment)}
                >
                  Edit
                </button>
              )}
              {showDelete && (
                <button
                  className="comment-action comment-delete"
                  disabled={deletingCommentId === comment?.id}
                  title="Delete comment"
                  onClick={() => onDelete(comment)}
                  type="button"
                >
                  {deletingCommentId === comment?.id ? 'Deleting…' : 'Delete'}
                </button>
              )}
              {showPin && (
                <div className="comment-more-menu">
                  <button
                    aria-expanded={pinMenuOpen}
                    aria-haspopup="menu"
                    aria-label="More comment actions"
                    className="comment-more-button"
                    type="button"
                    onClick={() => setPinMenuOpen(open => !open)}
                  >
                    ⋯
                  </button>
                  {pinMenuOpen && (
                    <div className="comment-more-options" role="menu">
                      <button
                        disabled={pendingPinId === comment?.id}
                        role="menuitem"
                        type="button"
                        onClick={() => {
                          setPinMenuOpen(false);
                          onTogglePin(comment);
                        }}
                      >
                        <PinIcon />
                        {pendingPinId === comment?.id
                          ? 'Saving…'
                          : comment.is_pinned ? 'Unpin Comment' : 'Pin Comment'}
                      </button>
                    </div>
                  )}
                </div>
              )}

              <button
                className={`comment-vote${vote === 1 ? ' is-selected' : ''}${pendingVoteId === comment?.id ? ' comment-vote-wait' : ''}`}
                aria-label="Upvote"
                aria-pressed={vote === 1}
                disabled={pendingVoteId === comment?.id || comment.author_id === currentProfile?.userId}
                onClick={() => onVote(comment, 1)}
              >
                {/* upvote */}
                <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 4 3.5 19h17L12 4Z" /></svg>
              </button>
              <span className="comment-vote-total">{voteCount}</span>
              <button
                className={`comment-vote${vote === -1 ? ' is-selected' : ''}`}
                aria-label="Downvote"
                aria-pressed={vote === -1}
                disabled={pendingVoteId === comment?.id || comment.author_id === currentProfile?.userId}
                onClick={() => onVote(comment, -1)}
              >
                {/* downvote */}
                <svg aria-hidden="true" viewBox="0 0 24 24"><path d="m3.5 5 8.5 15L20.5 5h-17Z" /></svg>
              </button>
            </div>
          )}
        </header>
        {isForm && (
          <form className="post-composer" onSubmit={onSubmit}>
            <div className="post-composer-main">
              <label htmlFor={formId}>{formPrompt}</label>
              <MentionTextarea
                aria-label={formAriaLabel}
                id={formId}
                maxLength={5000}
                onChange={onTextChange}
                placeholder={formPlaceholder}
                required
                rows={3}
                value={text}
              />
              <div className="post-actions">
                <button className="button-primary" disabled={submitting} type="submit">
                  {submitting ? 'Posting…' : 'Post'}
                </button>
                {onCancel && <button className="post-cancel" onClick={onCancel} type="button">Cancel</button>}
              </div>
            </div>
          </form>
        )}
        {!isForm && editingCommentId === comment?.id && (
          <form className="comment-edit-form" onSubmit={event => onEditSubmit(event, comment)}>
            <textarea
              aria-label="Edit"
              maxLength={5000}
              onChange={event => onEditTextChange(event.target.value)}
              required
              rows={4}
              value={editingCommentText}
            />
            <div className="comment-edit-actions">
              <button className="button-primary" disabled={submittingEdit} type="submit">
                {submittingEdit ? 'Saving…' : 'Save'}
              </button>
              <button className="comment-action" disabled={submittingEdit} onClick={onEditCancel} type="button">
                Cancel
              </button>
            </div>
          </form>
        )}
        {!isForm && editingCommentId !== comment?.id &&
          <div>
            <p className="comment-body"><MentionText body={comment.body} format={parseFormatting} /></p>
            <div className="comment-actions">
              {level < 5 && <button className="comment-action" onClick={() => onReply(rootComment)}>Comment</button>}
              {comment.replies?.length > 0 && (
                <button
                  className="comment-reply-count"
                  type="button"
                  aria-expanded={repliesExpanded}
                  aria-label={`${repliesExpanded ? 'Collapse' : 'Expand'} ${comment.replies.length} ${comment.replies.length === 1 ? 'reply' : 'replies'}`}
                  onClick={() => setRepliesExpanded(expanded => !expanded)}
                >
                  {comment.replies.length} {comment.replies.length === 1 ? 'comment' : 'comments'}
                </button>
              )}
            </div>
          </div>
        }
      </div>
    </div>
  );
}