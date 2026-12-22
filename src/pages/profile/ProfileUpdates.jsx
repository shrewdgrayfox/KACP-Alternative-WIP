import { useRef, useState } from 'react';
import { supabase } from '../../lib/supabase';
import MentionText from '../../components/MentionText';

const MAX_UPDATE_LENGTH = 500;
const PROFILE_UPDATES_PAGE_SIZE = 10;

export default function ProfileUpdates({
  profile,
  initialPosts = [],
  initialHasMore = false,
  isOwnProfile,
}) {
  const [posts, setPosts] = useState(initialPosts);
  const [body, setBody] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [loadingMore, setLoadingMore] = useState(false);
  const [deletingPostId, setDeletingPostId] = useState('');
  const [nextOffset, setNextOffset] = useState(initialPosts.length);
  const loadingMoreRef = useRef(false);

  async function submitUpdate(event) {
    event.preventDefault();
    const trimmedBody = body.trim();
    if (!trimmedBody || saving || loadingMoreRef.current || deletingPostId) return;

    setSaving(true);
    setError('');
    setSaved(false);
    try {
      const { data, error: insertError } = await supabase.from('profile_posts')
        .insert({ author_id: profile.id, body: trimmedBody })
        .select('id,author_id,body,created_at')
        .single();
      if (insertError) throw new Error(insertError.message);
      if (!data) throw new Error('Your update could not be published.');

      setPosts(current => [data, ...current.filter(post => post.id !== data.id)]);
      setNextOffset(current => current + 1);
      setBody('');
      setSaved(true);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : String(submitError));
    } finally {
      setSaving(false);
    }
  }

  async function loadMorePosts() {
    if (!hasMore || loadingMoreRef.current || saving || deletingPostId) return;

    loadingMoreRef.current = true;
    setLoadingMore(true);
    setError('');
    try {
      const { data, error: queryError } = await supabase.from('profile_posts')
        .select('id,author_id,body,created_at')
        .eq('author_id', profile.id)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(nextOffset, nextOffset + PROFILE_UPDATES_PAGE_SIZE - 1);
      if (queryError) throw new Error(queryError.message);

      const nextPosts = data ?? [];
      setPosts(current => [
        ...current,
        ...nextPosts.filter(post => !current.some(existing => existing.id === post.id)),
      ]);
      setNextOffset(current => current + nextPosts.length);
      setHasMore(nextPosts.length === PROFILE_UPDATES_PAGE_SIZE);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : String(loadError));
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }

  async function deletePost(post) {
    if (!isOwnProfile || loadingMoreRef.current || deletingPostId ||
      !window.confirm('Delete this update? This cannot be undone.')) return;

    setDeletingPostId(post.id);
    setError('');
    try {
      const { data, error: deleteError } = await supabase.from('profile_posts')
        .delete()
        .eq('id', post.id)
        .eq('author_id', profile.id)
        .select('id')
        .maybeSingle();
      if (deleteError) throw new Error(deleteError.message);
      if (!data) throw new Error('This update could not be deleted.');

      setPosts(current => current.filter(item => item.id !== post.id));
      setNextOffset(current => Math.max(0, current - 1));
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : String(deleteError));
    } finally {
      setDeletingPostId('');
    }
  }

  function handlePostsScroll(event) {
    const element = event.currentTarget;
    if (element.scrollTop + element.clientHeight >= element.scrollHeight - 60) {
      void loadMorePosts();
    }
  }

  if (!isOwnProfile && posts.length === 0) return null;

  return (
    <section className="profile-updates" aria-labelledby="profile-updates-heading">
      <div className="profile-updates-feed">
        <h2 id="profile-updates-heading">{isOwnProfile ? 'Your updates' : 'Creator updates'}</h2>
        {posts.length > 0 ? (
          <>
            <ul
              className="profile-update-list"
              aria-label="Profile updates"
              tabIndex={0}
              onScroll={handlePostsScroll}
            >
              {posts.map(post => (
                <li className="profile-update" key={post.id}>
                  <p><MentionText body={post.body} /></p>
                  <div className="profile-update-meta">
                    <time dateTime={post.created_at}>{new Date(post.created_at).toLocaleString()}</time>
                    {isOwnProfile && (
                      <button
                        className="profile-update-delete"
                        type="button"
                        disabled={Boolean(deletingPostId) || loadingMore}
                        onClick={() => void deletePost(post)}
                      >
                        {deletingPostId === post.id ? 'Deleting…' : 'Delete'}
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            {hasMore && (
              <button
                className="profile-update-load-more"
                type="button"
                disabled={loadingMore || saving || Boolean(deletingPostId)}
                onClick={() => void loadMorePosts()}
              >
                {loadingMore ? 'Loading…' : 'Load older updates'}
              </button>
            )}
          </>
        ) : (
          <p className="profile-updates-empty">Your subscriber updates will appear here.</p>
        )}
        {error && <p className="profile-update-message profile-update-error" role="alert">{error}</p>}
      </div>

      {isOwnProfile && (
        <form className="profile-update-form" onSubmit={event => void submitUpdate(event)}>
          <label htmlFor="profile-update-body">Notify subscribers</label>
          <textarea
            id="profile-update-body"
            value={body}
            onChange={event => {
              setBody(event.target.value);
              setSaved(false);
            }}
            maxLength={MAX_UPDATE_LENGTH}
            rows={3}
            placeholder="Share a short update with your subscribers…"
          />
          <div className="profile-update-form-footer">
            <span>{body.length}/{MAX_UPDATE_LENGTH}</span>
            <button className="button-primary" type="submit" disabled={saving || loadingMore || Boolean(deletingPostId) || !body.trim()}>
              {saving ? 'Posting…' : 'Post update'}
            </button>
          </div>
          <p className="profile-update-hint">Your update will appear here and notify your subscribers.</p>
          {saved && <p className="profile-update-message" role="status">Update posted.</p>}
        </form>
      )}
    </section>
  );
}
