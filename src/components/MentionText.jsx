import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import ProfileAvatar from './ProfileAvatar';
import { supabase } from '../lib/supabase';

function MentionLink({ username }) {
  const [profile, setProfile] = useState(null);
  const [error, setError] = useState('');
  const [hovered, setHovered] = useState(false);

  useEffect(() => {
    let active = true;
    supabase.from('profiles')
      .select('id,username,avatar_url,bio')
      .ilike('username', username.replace(/[\\%_]/g, '\\$&'))
      .maybeSingle()
      .then(({ data, error: queryError }) => {
        if (!active) return;
        setProfile(data);
        setError(queryError?.message ?? '');
      })
      .catch(queryError => {
        if (active) setError(queryError instanceof Error ? queryError.message : String(queryError));
      });
    return () => { active = false; };
  }, [username]);

  if (!profile) {
    return <span className="mention-text" title={error || `@${username}`}>@{username}</span>;
  }

  return (
    <span
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setHovered(true)}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setHovered(false);
      }}
    >
      <Link className="mention-text" to={`/profile/${profile.id}`}>@{profile.username}</Link>
      {hovered && (
        <span className="mention-profile-card">
          <ProfileAvatar avatarUrl={profile.avatar_url} size="small" />
          <span>
            <strong>@{profile.username}</strong>
            {profile.bio && <span className="mention-profile-bio">{profile.bio}</span>}
          </span>
        </span>
      )}
    </span>
  );
}

function ExternalLink({ url }) {
  function confirmLeave(event) {
    const link = event.currentTarget;
    if (event.button > 1 || link.origin === window.location.origin || /(^|\.)clovercode\.org$/.test(link.hostname)) return;
    if (!window.confirm(`You're leaving this site and going to:\n\n${link.href}`)) event.preventDefault();
  }

  return (
    <a href={url} rel="noreferrer" target="_blank" onClick={confirmLeave} onAuxClick={confirmLeave}>
      {url}
    </a>
  );
}

export default function MentionText({ body, format = text => text }) {
  const parts = [];
  const tokenPattern = /https?:\/\/[^\s]*[^\s.,!?;:'")]|@[a-zA-Z0-9_]{3,24}/g;
  let lastIndex = 0;
  let match;

  while ((match = tokenPattern.exec(body))) {
    const token = match[0];
    if (token.startsWith('@') && match.index > 0 && /[a-zA-Z0-9_]/.test(body[match.index - 1])) continue;
    if (match.index > lastIndex) parts.push(format(body.slice(lastIndex, match.index)));
    parts.push(token.startsWith('@')
      ? <MentionLink key={`${match.index}-${token}`} username={token.slice(1)} />
      : <ExternalLink key={`${match.index}-${token}`} url={token} />);
    lastIndex = tokenPattern.lastIndex;
  }
  if (lastIndex < body.length) parts.push(format(body.slice(lastIndex)));
  return parts;
}