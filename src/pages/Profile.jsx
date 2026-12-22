import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import ProfileAvatar from '../components/ProfileAvatar'
import RoleBadges from '../components/RoleBadges'
import FlagForm from '../components/FlagForm'
import { useAuth } from '../lib/AuthContext'
import { supabase } from '../lib/supabase'
import pencil from '../assets/pencil.png';
import FlagIcon from '@mui/icons-material/Flag';

function SubscriberIcon({isOwnProfile, subscribers}) {
  return (<div className='profile-subscribers'>
    <span className='material-symbols-outlined'>group</span>
    <span className='subscribers-count'>{subscribers}</span>
  </div>)
}
function SubscribeButton({ isOwnProfile, subscribed, subscribers, handleSubscribe }) {
  const [isHovered, setIsHovered] = useState(false);
  const disabled = subscribed;
  const label = subscribed ? "Subscribed!" : "Subscribe"

  return (
    !isOwnProfile && <button
      className="button-primary profile-subscribe"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      disabled={disabled}
      onClick={handleSubscribe}
    >
      {label}
    </button>
  );
}

export default function Profile() {
  const { id } = useParams()
  const { session } = useAuth()
  const [profile, setProfile] = useState(null)
  const [projects, setProjects] = useState([])
  const [loading, setLoading] = useState(true)
  const [subscribers, setSubscribers] = useState(0)
  const [subscribed, setSubscribed] = useState(false)
  const [error, setError] = useState('')
  const [loadedId, setLoadedId] = useState()
  // The selected tab belongs to one profile; visiting another profile falls back to 'all'.
  const [tabState, setTabState] = useState({ id, tab: 'all' })
  const projectTab = tabState.id === id ? tabState.tab : 'all'
  const setProjectTab = tab => setTabState({ id, tab })
  const [starredProjects, setStarredProjects] = useState([])
  const [contributingProjects, setContributingProjects] = useState([])
  const [flagFormOpen, setFlagFormOpen] = useState(false);


  async function handleSubscribe () {
    if (!session) {
      alert('You must be logged in to subscribe.')
      return
    }

    if (session?.user.id === profile?.id) {
      alert('You cannot subscribe to your own profile.')
      return
    }

    try {
      const { data, error: subscribeError } = await supabase.rpc('subscribe_to_profile', {
        subscriber_id: session.user.id,
        profile_id: profile.id
      })
      if (subscribeError) {
        // Not setError(): that would replace the whole profile page with the error
        alert(subscribeError.message)
        return
      }
      setSubscribers(data.subscriber_count)
      setSubscribed(data.is_subscribed)
    } catch {
      alert('Failed to subscribe.')
    }
  }

  useEffect(() => {
    let active = true;

    async function loadProfile() {
      try {
        if (!id) {
          setError('This profile link is missing an ID.');
          setLoading(false);
          setLoadedId(id);
          return;
        }

        const { data, error: profileError } = await supabase.from('profiles')
          .select('id,username,bio,avatar_url,project_moderators(role)')
          .eq('id', id)
          .maybeSingle();

        if (!active) return;
        if (profileError) {
          setError(profileError.message);
          setLoading(false);
          setLoadedId(id);
          return;
        }
        if (!data) {
          setError('This profile could not be found.');
          setLoading(false);
          setLoadedId(id);
          return;
        }

        setProfile(data)

        // Subscriber count, and whether the signed-in user is already subscribed
        const { data: subscription } = await supabase.rpc('get_profile_subscription', { profile_id: id })
        if (!active) return;
        setSubscribers(subscription?.subscriber_count ?? 0)
        setSubscribed(Boolean(subscription?.is_subscribed))

        let projectData, projectError;

        if (session?.user.id === id) {
          ({ data: projectData, error: projectError } = await supabase.from('projects')
            .select('id,title,is_published,vote_count,tags,created_at,thumbnail:code->>thumbnail')
            .eq('author_id', id)
            .order('created_at', { ascending: false })
          );
        } else {
          ({ data: projectData, error: projectError } = await supabase.from('projects')
            .select('id,title,is_published,vote_count,tags,created_at,thumbnail:code->>thumbnail')
            .eq('author_id', id)
            .eq('is_published', true)
            .order('created_at', { ascending: false })
          );
        }

        if (!active) return;
        let loadError = projectError?.message ?? '';
        if (projectError) {
          setError(projectError.message);
        } else {
          setProjects(projectData ?? []);
        }

        if (session?.user.id === id) {
          const { data: favoriteRows, error: favoriteError } = await supabase.from('project_favorites')
            .select('project_id')
            .eq('user_id', id)
            .order('created_at', { ascending: false });

          if (!active) return;
          if (favoriteError) {
            loadError = favoriteError.message;
            setError(favoriteError.message);
          } else {
            const favoriteIds = (favoriteRows ?? []).map(row => row.project_id);
            if (favoriteIds.length === 0) {
              setStarredProjects([]);
            } else {
              const { data: favoriteProjects, error: favoriteProjectsError } = await supabase.from('projects')
                .select('id,title,is_published,vote_count,tags,created_at,thumbnail:code->>thumbnail')
                .in('id', favoriteIds)
                .eq('is_published', true);

              if (!active) return;
              if (favoriteProjectsError) {
                loadError = favoriteProjectsError.message;
                setError(favoriteProjectsError.message);
              } else {
                setStarredProjects(favoriteProjects ?? []);
              }
            }
          }
        } else {
          setStarredProjects([]);
        }

        const { data: contributorRows, error: contributorRowsError } = await supabase
          .from('project_contributors')
          .select('project_id')
          .eq('user_id', id)
          .order('created_at', { ascending: false });

        if (!active) return;
        if (contributorRowsError) {
          loadError = contributorRowsError.message;
          setError(contributorRowsError.message);
        } else {
          const contributedIds = [...new Set((contributorRows ?? []).map(row => row.project_id))];
          if (contributedIds.length === 0) {
            setContributingProjects([]);
          } else {
            let contributedQuery = supabase
              .from('projects')
              .select('id,title,is_published,vote_count,created_at,thumbnail:code->>thumbnail')
              .in('id', contributedIds)
              .order('created_at', { ascending: false });

            if (session?.user.id !== id) {
              contributedQuery = contributedQuery.eq('is_published', true);
            }

            const { data: contributedProjects, error: contributedProjectsError } = await contributedQuery;
            if (!active) return;
            if (contributedProjectsError) {
              loadError = contributedProjectsError.message;
              setError(contributedProjectsError.message);
            } else {
              setContributingProjects(contributedProjects ?? []);
            }
          }
        }

        setError(loadError);
        setLoading(false);
        setLoadedId(id);
      } catch (loadError) {
        if (!active) return;
        setError(`Couldn’t load profile: ${loadError instanceof Error ? loadError.message : String(loadError)}`);
        setLoading(false);
        setLoadedId(id);
      }
    }

    void loadProfile();
    return () => { active = false; };
  }, [id, session]);

  if (loading || loadedId !== id) {
    return <main className="profile-page"><p className="state-message">Loading profile…</p></main>;
  }
  if (error || !profile) {
    return (
      <main className="profile-page">
        <p className="state-message state-error" role="alert">{error || 'This profile could not be found.'}</p>
      </main>
    );
  }

  const isOwnProfile = session?.user.id === profile.id;

  const [visibleProjects, emptyProjectMessage] = (() => {
    if (projectTab === "published") 
      return [projects.filter(project => project.is_published), "No published programs."];

    else if (projectTab === 'unpublished') 
      return [projects.filter(project => !project.is_published), "No unpublished programs."];

    else if (projectTab === 'starred') 
      return [starredProjects, "No starred programs."];

    else if (projectTab === 'contributing') 
      return [contributingProjects, "Not contributing to any programs."];

    else return [projects, "No programs."];
  })();

  return (
    <main className="profile-page">
      <section className="profile-wrapper">
        <section className="profile-hero">
          <ProfileAvatar avatarUrl={profile.avatar_url} size="large" />
          <div className="profile-details">
            <h1>
              {profile.username || 'New creator'}
              <RoleBadges roles={profile.project_moderators} />
            </h1>
            {profile.bio && <p className="profile-bio">{profile.bio}</p>}
            <div className="profile-subscribing">
              <SubscriberIcon isOwnProfile={isOwnProfile} subscribers={subscribers} />
              <SubscribeButton isOwnProfile={isOwnProfile} subscribed={subscribed} subscribers={subscribers} handleSubscribe={handleSubscribe} />
              {isOwnProfile && <Link className="button-secondary" to={`/subscriptions/${profile.id}`}>Your subscriptions</Link>}
            </div>
          </div>
          {session?.user.id === profile.id &&
            <Link className="button-secondary profile-edit-link" to="/profile/edit"><img src={pencil} alt="Edit profile" style={{ width: '20px' }} /></Link>}
          {session?.user.id !== profile.id &&
            <button className='report-user' onClick={() => setFlagFormOpen(true)}><FlagIcon /> Report User</button>
          }
        </section>
        <section className="profile-projects">
          <div className="section-heading">
            <h2>Programs</h2>
          </div>
          {isOwnProfile && (
          <div className="profile-project-tabs" role="tablist" aria-label="Program visibility">
            <button
              type="button"
              className={`profile-project-tab${projectTab === 'all' ? ' is-active' : ''}`}
              role="tab"
              aria-selected={projectTab === 'all'}
              onClick={() => setProjectTab('all')}
            >
              All
            </button>
            <button
              type="button"
              className={`profile-project-tab${projectTab === 'published' ? ' is-active' : ''}`}
              role="tab"
              aria-selected={projectTab === 'published'}
              onClick={() => setProjectTab('published')}
            >
              Published
            </button>
            
              <button
                type="button"
                className={`profile-project-tab${projectTab === 'unpublished' ? ' is-active' : ''}`}
                role="tab"
                aria-selected={projectTab === 'unpublished'}
                onClick={() => setProjectTab('unpublished')}
              >
                Unpublished
              </button>
            <button
              type="button"
              className={`profile-project-tab${projectTab === 'starred' ? ' is-active' : ''}`}
              role="tab"
              aria-selected={projectTab === 'starred'}
              onClick={() => setProjectTab('starred')}
            >
              Starred

            </button>
            <button
              type="button"
              className={`profile-project-tab${projectTab === 'contributing' ? ' is-active' : ''}`}
              role="tab"
              aria-selected={projectTab === 'contributing'}
              onClick={() => setProjectTab('contributing')}
            >
              Contributing
            
            </button>
          </div>
          )}
          {visibleProjects.length === 0
            ? <p className="state-message" role="tabpanel">{emptyProjectMessage}</p>
            : <div className="project-grid">
              {visibleProjects.map(project => (
                <article className="project-card" key={project.id}>
                  {project.tags && project.tags.toLowerCase() !== 'other' && (
                    <span className="project-card-tag" title={project.tags}>
                      {project.tags.toUpperCase()}
                    </span>
                  )}
                  <Link className="project-card-preview" to={`/project/${project.id}`} aria-label={project.title}>
                    {project.thumbnail && <img src={project.thumbnail} alt="" loading="lazy" />}
                  </Link>
                  <div className="project-card-details">
                    {session?.user.id === profile.id && !project.is_published && (
                      <span className="unpublished-badge" title="This project is not visible to the public. Go into the project and into to the settings to publish it!">Unpublished</span>
                    )}
                    {session?.user.id === profile.id && project.is_published && (
                      <span className="published-badge" title="This project is visible to the public.">Published</span>
                    )}
                    <div className="project-card-title-row">
                      <h2><Link to={`/project/${project.id}`}>{project.title}</Link></h2>
                      <span className="project-card-votes" title={`${project.vote_count ?? 0} ${(project.vote_count ?? 0) === 1 ? 'vote' : 'votes'}`}>
                        {project.vote_count ?? 0} {(project.vote_count ?? 0) === 1 ? 'Vote' : 'Votes'}
                      </span>
                    </div>
                    <div className="project-card-meta" aria-label="Program stats">
                      {project.created_at && (
                        <time dateTime={project.created_at}>
                          {new Date(project.created_at).toLocaleDateString(undefined, {
                            year: 'numeric',
                            month: 'short',
                            day: 'numeric',
                          })}
                        </time>
                      )}
                    </div>
                  </div>
                </article>
              ))}
            </div>}
        </section>
      </section>

      {flagFormOpen && <FlagForm targetType='user' target={profile} setFlagFormIsOpen={setFlagFormOpen} />}
    </main>
  );
}