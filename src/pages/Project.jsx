import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import CodeEditor from '../components/CodeEditor/main';
import { signIn, useAuth } from '../lib/AuthContext';
import { supabase } from '../lib/supabase';
import { deleteProjectCode, getProjectCode, isStoredProject } from '../lib/project-storage';
import { saveProjectSettings } from '../lib/projectSettings';
import { useProfileStatus } from '../App';
import FlagForm from '../components/FlagForm'
import ProfileAvatar from '../components/ProfileAvatar';
import ProjectLowerSection from './project-editor/ProjectLowerSection';
import {
  getCanvasDimension,
  isValidCanvasDimension,
  MIN_CANVAS_DIMENSION,
  MAX_CANVAS_DIMENSION,
} from '../lib/canvasDimensions';
import handleSubscribe from './profile/subscribe';

const discussionTabs = [
  { id: 'help', label: 'Help Requests' },
  { id: 'questions', label: 'Questions' },
  { id: 'tips_thanks', label: 'Comments' },
];

function getProfile(profiles) {
  return Array.isArray(profiles) ? profiles[0] : profiles;
}

function buildThreads(comments) {
  const threads = comments.map(comment => ({ ...comment, replies: [] }));
  const byId = new Map(threads.map(comment => [comment.id, comment]));
  const roots = [];

  for (const comment of threads) {
    let root = comment;
    const visited = new Set();
    while (root.parent_id && byId.has(root.parent_id) && !visited.has(root.id)) {
      visited.add(root.id);
      root = byId.get(root.parent_id);
    }

    if (root.id === comment.id) roots.push(comment);
    else root.replies.push(comment);
  }

  function containsPinned(comment) {
    return comment.is_pinned || comment.replies.some(containsPinned);
  }

  function sortReplies(comment) {
    comment.replies.sort((left, right) => {
      const leftPinned = containsPinned(left);
      const rightPinned = containsPinned(right);
      if (leftPinned !== rightPinned) return leftPinned ? -1 : 1;
      return new Date(left.created_at).getTime() - new Date(right.created_at).getTime();
    });
    comment.replies.forEach(sortReplies);
  }

  roots.forEach(sortReplies);
  return roots;
}

function isProjectRecord(value) {
  if (!value || typeof value !== 'object') return false;
  const project = value;
  if (typeof project.id !== 'string' || typeof project.title !== 'string') return false;
  if (typeof project.author_id !== 'string' || typeof project.is_published !== 'boolean') return false;
  if (!project.code || typeof project.code !== 'object') return false;
  const code = project.code;
  if (code.format === 'pjs') return typeof code.source === 'string';
  if (code.format === 'single') return typeof code.source === 'string';
  if (code.format === 'multifile') {
    return Array.isArray(code.files)
      && code.files.length > 0
      && code.files.every(file => file && typeof file.name === 'string' && typeof file.content === 'string');
  }
  return typeof code.html === 'string' && typeof code.css === 'string' && typeof code.js === 'string';
}

export default function Project() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { session, loading: authLoading } = useAuth();
  const [project, setProject] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [discussionTab, setDiscussionTab] = useState('tips_thanks');
  const [projectTab, setProjectTab] = useState('documentation');
  const [discussionData, setDiscussionData] = useState({ key: '', comments: [], error: '' });
  const [spinOffData, setSpinOffData] = useState({ key: '', projects: [], error: '' });
  const [commentSort, setCommentSort] = useState('recent');
  const [commentText, setCommentText] = useState('');
  const [replyText, setReplyText] = useState('');
  const [replyTo, setReplyTo] = useState(null);
  const [discussionActionError, setDiscussionActionError] = useState('');
  const [discussionRefresh, setDiscussionRefresh] = useState(0);
  const [moderatorCheck, setModeratorCheck] = useState({ userId: null, isModerator: false, error: '' });
  const [submittingComment, setSubmittingComment] = useState(false);
  const [pendingVote, setPendingVote] = useState('');
  const [deletingCommentId, setDeletingCommentId] = useState('');
  const [editingCommentId, setEditingCommentId] = useState('');
  const [editingCommentText, setEditingCommentText] = useState('');
  const [submittingEdit, setSubmittingEdit] = useState(false);
  const [pendingPinId, setPendingPinId] = useState('');
  const [settingOpen, setSettingOpen] = useState(false);
  const [settingTitle, setSettingTitle] = useState('');
  const [settingPublished, setSettingPublished] = useState(false);
  const [settingTag, setSettingTag] = useState('other');
  const [settingCanvasWidth, setSettingCanvasWidth] = useState('400');
  const [settingCanvasHeight, setSettingCanvasHeight] = useState('400');
  const [settingSaving, setSettingSaving] = useState(false);
  const [settingDeleting, setSettingDeleting] = useState(false);
  const [settingError, setSettingError] = useState('');
  const [flagFormIsOpen, setFlagFormIsOpen] = useState(false);
  const [collabOpen, setCollabOpen] = useState(false);
  const [contributorUsername, setContributorUsername] = useState('');
  const [contributorSuggestions, setContributorSuggestions] = useState([]);
  const [contributorSuggestionIndex, setContributorSuggestionIndex] = useState(0);
  const [contributorLookupError, setContributorLookupError] = useState('');
  const [contributors, setContributors] = useState([]);
  const [collabSaving, setCollabSaving] = useState(false);
  const [collabError, setCollabError] = useState('');
  const [collabStatus, setCollabStatus] = useState('');
  const [userInfoCache] = useState({}); // Cache for storing user info on discussions
  const discussionSectionRef = useRef(null);
  const currentUserId = session?.user.id ?? null;
  const projectId = project?.id;
  // const votes = project?.votes ?? []; (contains users that )
  // const vote_count = votes.length || 0;
  const [votedProjectId, setVotedProjectId] = useState(null);
  const [starredProjectId, setStarredProjectId] = useState(null);
  const [starSaving, setStarSaving] = useState(false);
  const voted = Boolean(currentUserId && projectId && votedProjectId === projectId);
  const starred = Boolean(currentUserId && projectId && starredProjectId === projectId);
  const [subscribedAuthorId, setSubscribedAuthorId] = useState(null);
  const authorId = project?.author_id;
  const subscribed = Boolean(currentUserId && authorId && subscribedAuthorId === authorId);
  const canDiscuss = Boolean(project?.is_published);
  const canStartHelpRequest = Boolean(currentUserId && project?.author_id === currentUserId);
  const discussionKey = `${projectId ?? ''}:${discussionTab}:${discussionRefresh}`;
  const hasDiscussionData = discussionData.key === discussionKey;
  const hasSpinOffData = spinOffData.key === projectId;
  const comments = hasDiscussionData ? discussionData.comments : [];
  const commentsLoading = Boolean(projectId && canDiscuss && !hasDiscussionData);
  const discussionLoadError = hasDiscussionData ? discussionData.error : '';
  const discussionError = discussionActionError || discussionLoadError;
  const isModerator = Boolean(currentUserId && moderatorCheck.userId === currentUserId && moderatorCheck.isModerator);
  const moderatorError = currentUserId && moderatorCheck.userId === currentUserId ? moderatorCheck.error : '';
  const isProjectOwner = Boolean(currentUserId && project?.author_id === currentUserId);
  const canPinComments = isProjectOwner;

  const profile = useProfileStatus(session?.user?.id);

  useEffect(() => {
    if (!settingOpen) return;

    function handleEscape(event) {
      if (event.key === 'Escape' && !settingSaving) setSettingOpen(false);
    }

    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [settingOpen, settingSaving]);


  useEffect(() => {
    const query = contributorUsername.trim().replace(/^@/, '');
    if (!collabOpen || query.length === 0) {
      return;
    }

    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const pattern = query.replace(/[\\%_]/g, '\\$&');
        const { data, error } = await supabase
          .from('profiles')
          .select('id,username,avatar_url')
          .ilike('username', `${pattern}%`)
          .order('username')
          .limit(8);

        if (active) {
          const unavailableIds = new Set([
            project.author_id,
            ...contributors.map(contributor => contributor.id),
          ]);
          setContributorSuggestions(error
            ? []
            : (data ?? []).filter(profile => !unavailableIds.has(profile.id)));
          setContributorLookupError(error?.message ?? '');
          setContributorSuggestionIndex(0);
        }
      } catch {
        if (active) {
          setContributorSuggestions([]);
          setContributorLookupError('Could not load username suggestions.');
        }
      }
    }, 120);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [collabOpen, contributorUsername, contributors, project?.author_id]);

  useEffect(() => {
    if (authLoading) return;
    let active = true;

    async function loadProject() {
      if (!id) {
        setError('This project link is missing an ID.');
        setLoading(false);
        return;
      }

      const { data, error: queryError } = await supabase.from('projects')
        .select('id,title,author_id,is_published,vote_count,tags,created_at,updated_at,code,profiles(id,username,avatar_url,project_moderators(role)),project_contributors(user_id,profiles(id,username,avatar_url))')
        .eq('id', id)
        .maybeSingle();

      if (data.is_published) setProjectTab("discussion");

      if (!active) return;
      if (queryError) {
        setError(queryError.message);
      } else if (!data || (!data.is_published
        && data.author_id !== currentUserId
        && !(data.project_contributors ?? []).some(contributor => contributor.user_id === currentUserId))) {
        setError('This project doesn’t exist or isn’t available to you.');
      } else {
        try {
          const stored = isStoredProject(data.code);
          const storageSession = stored && !data.is_published
            ? (await supabase.auth.getSession()).data.session
            : null;
          const code = await getProjectCode(data, storageSession);
          if (!active) return;
          const loaded = {
            ...data,
            canvas_width: code.canvasWidth,
            canvas_height: code.canvasHeight,
            code,
            code_storage: stored ? 'spektor' : 'supabase',
          };
          if (!isProjectRecord(loaded)) throw new Error('This project has invalid code.');
          setProject(loaded);
        } catch (loadError) {
          if (!active) return;
          setError(loadError instanceof Error ? loadError.message : String(loadError));
        }
      }
      if (active) setLoading(false);
    }

    void loadProject();
    return () => { active = false; };
  }, [authLoading, id, currentUserId]);

  useEffect(() => {
    if (!projectId || projectTab !== 'spin-offs') return;
    let active = true;

    supabase.from('projects')
      .select('id,title,author_id,created_at,thumbnail:code->>thumbnail,profiles(username)')
      .eq('parent_project_id', projectId)
      .eq('is_published', true)
      .order('created_at', { ascending: false })
      .then(({ data, error: queryError }) => {
        if (!active) return;
        setSpinOffData({
          key: projectId,
          projects: queryError ? [] : data ?? [],
          error: queryError?.message ?? '',
        });
      })
      .catch(loadError => {
        if (!active) return;
        setSpinOffData({
          key: projectId,
          projects: [],
          error: loadError instanceof Error ? loadError.message : String(loadError),
        });
      });

    return () => { active = false; };
  }, [projectId, projectTab]);

  useEffect(() => {
    if (!projectId || !canDiscuss) return;
    let active = true;

    let query = supabase.from('project_comments')
      .select('id,project_id,author_id,parent_id,category,body,upvotes,downvotes,is_pinned,pinned_at,created_at,profiles(username,avatar_url,project_moderators(role)),project_comment_votes(value)')
      .eq('project_id', projectId);
    query = discussionTab === 'tips_thanks'
      ? query.in('category', ['tips', 'thanks'])
      : query.eq('category', discussionTab);

    query.order('created_at', { ascending: true })
      .then(({ data, error: queryError }) => {
        if (!active) return;
        setDiscussionData({
          key: discussionKey,
          comments: queryError ? [] : data ?? [],
          error: queryError?.message ?? '',
        });
      })
      .catch(loadError => {
        if (!active) return;
        setDiscussionData({
          key: discussionKey,
          comments: [],
          error: loadError instanceof Error ? loadError.message : String(loadError),
        });
      });

    return () => { active = false; };
  }, [projectId, canDiscuss, discussionTab, discussionRefresh, discussionKey]);

  useEffect(() => {
    if (!currentUserId) return;
    let active = true;

    supabase.rpc('is_project_moderator')
      .then(({ data, error: queryError }) => {
        if (!active) return;
        setModeratorCheck({
          userId: currentUserId,
          isModerator: data === true,
          error: queryError?.message ?? '',
        });
      })
      .catch(checkError => {
        if (active) {
          setModeratorCheck({
            userId: currentUserId,
            isModerator: false,
            error: checkError instanceof Error ? checkError.message : String(checkError),
          });
        }
      });

    return () => { active = false; };
  }, [currentUserId]);

  useEffect(() => {
    // `voted` / `starred` are derived with currentUserId && projectId, so nothing to reset when signed out.
    if (!projectId || !currentUserId) return;
    let active = true;
    supabase.from('project_votes')
      .select('project_id')
      .eq('project_id', projectId)
      .eq('user_id', currentUserId)
      .maybeSingle()
      .then(({ data }) => {
        if (active) setVotedProjectId(data ? projectId : null);
      });

    supabase.from('project_favorites')
      .select('project_id')
      .eq('project_id', projectId)
      .eq('user_id', currentUserId)
      .maybeSingle()
      .then(({ data }) => {
        if (active) setStarredProjectId(data ? projectId : null);
      });
    return () => { active = false; };
  }, [projectId, currentUserId]);
  useEffect(() => {
    if (!authorId || !currentUserId) return;
    let active = true;

    supabase.rpc('get_profile_subscription', { profile_id: authorId })
      .then(({ data }) => {
        if (active) setSubscribedAuthorId(data?.is_subscribed ? authorId : null);
      });

    return () => { active = false; };
  }, [authorId, currentUserId]);

  async function startDiscussionSignIn() {
    try {
      const { error: signInError } = await signIn('github');
      if (signInError) setDiscussionActionError(signInError.message);
    } catch (signInError) {
      setDiscussionActionError(signInError instanceof Error ? signInError.message : String(signInError));
    }
  }

  async function toggleStar() {
    if (!project || starSaving) return;
    if (!session) {
      await startDiscussionSignIn();
      return;
    }

    setStarSaving(true);
    setDiscussionActionError('');

    let result;
    if (starred) {
      result = await supabase.from('project_favorites')
        .delete()
        .eq('project_id', project.id)
        .eq('user_id', session.user.id);
    } else {
      result = await supabase.from('project_favorites')
        .insert({ project_id: project.id, user_id: session.user.id });
    }

    if (result.error) {
      setDiscussionActionError(result.error.message);
    } else {
      setStarredProjectId(starred ? null : project.id);
    }
    setStarSaving(false);
  }

  async function voteUpProject() {
    if (!project) return;
    if (!session) {
      await startDiscussionSignIn();
      return;
    }
    if (voted) return;

    // Optimistic: the button locks right away, then we confirm with the database
    setVotedProjectId(project.id);
    const { error: voteError } = await supabase.from('project_votes')
      .insert({ project_id: project.id, user_id: session.user.id });

    // 23505 = already voted (primary key), so the vote is there either way
    if (voteError && voteError.code !== '23505') {
      setVotedProjectId(null);
      setDiscussionActionError(voteError.message);
      return;
    }
    if (!voteError) {
      setProject(current => current && ({ ...current, vote_count: (current.vote_count ?? 0) + 1 }));
    }
  }

  async function submitComment(event, isReply = false) {
    event.preventDefault();
    if (!session) {
      await startDiscussionSignIn();
      return;
    }

    const body = (isReply ? replyText : commentText).trim();
    if (!body) return;
    setSubmittingComment(true);
    setDiscussionActionError('');

    try {
      if (!profile || profile.userId !== session.user.id) {
        setDiscussionActionError('Could not verify your account status. Please try again.');
        return;
      }
      if (profile.error) {
        setDiscussionActionError(`Could not verify your account status: ${profile.error}`);
        return;
      }
      if (profile.standing !== 'outstanding') {
        setDiscussionActionError('Your account is suspended or banned and cannot post right now.');
        return;
      }
      const { error: insertError } = await supabase.from('project_comments').insert({
        project_id: project.id,
        author_id: session.user.id,
        parent_id: isReply ? replyTo?.id ?? null : null,
        category: isReply && replyTo
          ? replyTo.category
          : discussionTab === 'tips_thanks' ? 'tips' : discussionTab,
        body,
      });

      if (insertError) {
        setDiscussionActionError(insertError.message);
      } else {
        if (isReply) {
          setReplyText('');
          setReplyTo(null);
        } else {
          setCommentText('');
        }
        setDiscussionRefresh(version => version + 1);
      }
    } catch (insertError) {
      setDiscussionActionError(insertError instanceof Error ? insertError.message : String(insertError));
    } finally {
      setSubmittingComment(false);
    }
  }

  async function voteOnComment(comment, value) {
    if (!session) {
      await startDiscussionSignIn();
      return;
    }

    setPendingVote(comment.id);
    setDiscussionActionError('');
    const currentVote = comment.project_comment_votes?.[0]?.value;

    try {
      if (comment.author_id === session?.user.id) {
        console.error("You cannot upvote or downvote your own comment");
        return;
      }
      let result;
      if (currentVote === value) {
        result = await supabase.from('project_comment_votes')
          .delete()
          .eq('comment_id', comment.id)
          .eq('user_id', session.user.id);
      } else if (currentVote === 1 || currentVote === -1) {
        result = await supabase.from('project_comment_votes')
          .update({ value })
          .eq('comment_id', comment.id)
          .eq('user_id', session.user.id);
      } else {
        result = await supabase.from('project_comment_votes')
          .insert({ comment_id: comment.id, user_id: session.user.id, value });
      }

      if (result.error) {
        setDiscussionActionError(result.error.message);
      } else {
        setDiscussionRefresh(version => version + 1);
      }
    } catch (voteError) {
      setDiscussionActionError(voteError instanceof Error ? voteError.message : String(voteError));
    } finally {
      setPendingVote('');
    }

  }

  async function deleteComment(comment) {
    if (!isModerator && comment.author_id !== currentUserId) return;
    if (!window.confirm('Delete this comment and its replies?')) return;

    setDeletingCommentId(comment.id);
    setDiscussionActionError('');
    try {
      const { error: deleteError } = await supabase.from('project_comments')
        .delete()
        .eq('id', comment.id);

      if (deleteError) {
        setDiscussionActionError(deleteError.message);
      } else {
        setDiscussionRefresh(version => version + 1);
      }
    } catch (deleteError) {
      setDiscussionActionError(deleteError instanceof Error ? deleteError.message : String(deleteError));
    } finally {
      setDeletingCommentId('');
    }
  }

  async function editComment(comment) {
    if (comment.author_id !== currentUserId) return;
    setEditingCommentId(comment.id);
    setEditingCommentText(comment.body);
  }

  function cancelCommentEdit() {
    setEditingCommentId('');
    setEditingCommentText('');
  }

  async function submitCommentEdit(event, comment) {
    event.preventDefault();
    const body = editingCommentText.trim();
    if (!body || comment.author_id !== currentUserId) return;

    setSubmittingEdit(true);
    setDiscussionActionError('');
    try {
      const { error: updateError } = await supabase.from('project_comments')
        .update({ body })
        .eq('id', comment.id);

      if (updateError) {
        setDiscussionActionError(updateError.message);
      } else {
        cancelCommentEdit();
        setDiscussionRefresh(version => version + 1);
      }
    } catch (updateError) {
      setDiscussionActionError(updateError instanceof Error ? updateError.message : String(updateError));
    } finally {
      setSubmittingEdit(false);
    }
  }

  async function toggleCommentPin(comment) {
    if (!canPinComments) return;

    setPendingPinId(comment.id);
    setDiscussionActionError('');
    try {
      const { error: pinError } = await supabase.rpc('set_project_comment_pin', {
        p_comment_id: comment.id,
        p_is_pinned: !comment.is_pinned,
      });

      if (pinError) {
        setDiscussionActionError(pinError.message);
      } else {
        setDiscussionRefresh(version => version + 1);
      }
    } catch (pinError) {
      setDiscussionActionError(pinError instanceof Error ? pinError.message : String(pinError));
    } finally {
      setPendingPinId('');
    }
  }

  function replyToComment(comment) {
    if (!session) {
      void startDiscussionSignIn();
      return;
    }
    setReplyTo(comment);
    setReplyText('');
  }

  function openHelpRequests() {
    setDiscussionTab('help');
    setReplyTo(null);
    setCommentText('');
    setReplyText('');
    setDiscussionActionError('');
    window.requestAnimationFrame(() => {
      discussionSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  function openSettings() {
    setSettingTitle(project.title);
    setSettingPublished(project.is_published);
    setSettingTag(project.tags ?? 'other');
    setSettingCanvasWidth(String(getCanvasDimension(project.canvas_width ?? project.code?.canvasWidth)));
    setSettingCanvasHeight(String(getCanvasDimension(project.canvas_height ?? project.code?.canvasHeight)));
    setSettingError('');
    setSettingOpen(true);
  }

  async function openCollab() {
    const isOwner = Boolean(project && currentUserId === project.author_id);
    const isContributor = Boolean(project?.project_contributors?.some(contributor =>
      contributor.user_id === currentUserId));
    if (!project || (!isOwner && !isContributor)) return;
    setContributorUsername('');
    setContributorSuggestions([]);
    setCollabError('');
    setCollabStatus('');
    setCollabOpen(true);

    const { data, error } = await supabase
      .from('project_contributors')
      .select('user_id,profiles(id,username,avatar_url)')
      .eq('project_id', project.id)
      .order('created_at', { ascending: true });

    if (error) {
      setCollabError(error.message);
      setContributors([]);
    } else {
      const profiles = (data ?? []).map(contributor => getProfile(contributor.profiles)).filter(Boolean);
      setContributors(isOwner
        ? profiles
        : profiles.filter(contributor => contributor.id === currentUserId));
    }
  }

  function closeCollab() {
    if (!collabSaving) {
      setCollabOpen(false);
      setContributorSuggestions([]);
      setContributorLookupError('');
    }
  }

  function chooseContributor(profile) {
    setContributorUsername(`@${profile.username}`);
    setContributorSuggestions([]);
  }

  function handleContributorKeyDown(event) {
    if (!contributorSuggestions.length) return;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setContributorSuggestionIndex(index => (index + 1) % contributorSuggestions.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setContributorSuggestionIndex(index =>
        (index + contributorSuggestions.length - 1) % contributorSuggestions.length);
    } else if (event.key === 'Enter' || event.key === 'Tab') {
      event.preventDefault();
      chooseContributor(contributorSuggestions[contributorSuggestionIndex]);
    } else if (event.key === 'Escape') {
      setContributorSuggestions([]);
    }
  }

  async function addContributor(event) {
    event.preventDefault();
    const username = contributorUsername.trim().replace(/^@/, '');
    if (!username) return;
    if (!session || currentUserId !== project.author_id) {
      setCollabError('Only the project owner can add contributors.');
      return;
    }

    setCollabSaving(true);
    setCollabError('');
    setCollabStatus('');

    try {
      const pattern = username.replace(/[\\%_]/g, '\\$&');
      const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select('id,username,avatar_url')
        .ilike('username', pattern)
        .maybeSingle();

      if (profileError) throw new Error(profileError.message);
      if (!profile) throw new Error(`No user named @${username} was found.`);
      if (profile.id === project.author_id) throw new Error('The project owner is already a contributor.');
      if (contributors.some(contributor => contributor.id === profile.id)) {
        throw new Error(`@${profile.username} is already a contributor.`);
      }

      const { error: inviteError } = await supabase
        .from('project_notifications')
        .insert({
          recipient_id: profile.id,
          actor_id: currentUserId,
          project_id: project.id,
          comment_id: null,
          notification_type: 'contributor_invite',
        });

      if (inviteError) {
        if (inviteError.code === '23505') throw new Error(`@${profile.username} already has a pending invitation.`);
        throw new Error(inviteError.message);
      }
      setCollabStatus(`Invitation sent to @${profile.username}.`);
      setContributorUsername('');
      setContributorSuggestions([]);
    } catch (addError) {
      setCollabError(addError instanceof Error ? addError.message : String(addError));
    } finally {
      setCollabSaving(false);
    }
  }

  async function removeContributor(profileId) {
    if (!session) return;
    const isOwner = currentUserId === project.author_id;
    if (!isOwner && profileId !== currentUserId) return;
    setCollabSaving(true);
    setCollabError('');

    const { error } = await supabase
      .from('project_contributors')
      .delete()
      .eq('project_id', project.id)
      .eq('user_id', profileId);

    if (error) {
      setCollabError(error.message);
    } else {
      setContributors(current => current.filter(contributor => contributor.id !== profileId));
      setProject(current => current ? {
        ...current,
        project_contributors: (current.project_contributors ?? []).filter(contributor =>
          getProfile(contributor.profiles)?.id !== profileId),
      } : current);
      if (profileId === currentUserId) {
        setCollabStatus('You are no longer a contributor to this project.');
      } else {
        setCollabStatus('Contributor removed.');
      }
    }
    setCollabSaving(false);
  }

  function closeSettings() {
    if (!settingSaving && !settingDeleting) setSettingOpen(false);
  }

  async function saveSettings(event) {
    event.preventDefault();

    if (!session || currentUserId !== project.author_id) {
      setSettingError('Only the project owner can change these settings.');
      return;
    }

    if (!isValidCanvasDimension(settingCanvasWidth) || !isValidCanvasDimension(settingCanvasHeight)) {
      setSettingError(`Canvas width and height must be whole numbers from ${MIN_CANVAS_DIMENSION} to ${MAX_CANVAS_DIMENSION}px.`);
      return;
    }

    if (!settingPublished && projectTab === "discussion") setProjectTab("documentation");

    const title = settingTitle.trim() || project.title;
    const canvasWidth = Number(settingCanvasWidth);
    const canvasHeight = Number(settingCanvasHeight);
    setSettingSaving(true);
    setSettingError('');
    
    try {
      const savedSettings = await saveProjectSettings(supabase, project, session, {
        title,
        is_published: settingPublished,
        canvas_width: canvasWidth,
        canvas_height: canvasHeight,
        tags: settingTag,
      });

      setProject(current => ({
        ...current,
        ...savedSettings,
      }));
      setSettingOpen(false);
    } catch (saveError) {
      setSettingError(saveError instanceof Error ? saveError.message : String(saveError));
    } finally {
      setSettingSaving(false);
    }
  }

  async function deleteProject() {
    if (!session || currentUserId !== project.author_id) {
      setSettingError('Only the project owner can delete this project.');
      return;
    }
    if (!window.confirm(`Delete "${project.title}"? This cannot be undone.`)) return;

    setSettingDeleting(true);
    setSettingError('');

    try {
      const { data, error: deleteError } = await supabase.from('projects')
        .delete()
        .eq('id', project.id)
        .eq('author_id', session.user.id)
        .select('id')
        .maybeSingle();

      if (deleteError) throw new Error(deleteError.message);
      if (!data) throw new Error('The project could not be deleted.');

      if (project.code_storage === 'spektor') {
        try {
          await deleteProjectCode(project.id, session);
        } catch (storageError) {
          console.warn('Project code cleanup failed:', storageError);
        }
      }

      setSettingOpen(false);
      navigate('/');
    } catch (deleteError) {
      setSettingError(deleteError instanceof Error ? deleteError.message : String(deleteError));
    } finally {
      setSettingDeleting(false);
    }
  }

  const threads = buildThreads(comments);
  const containsPinnedComment = comment => (
    comment.is_pinned || comment.replies.some(containsPinnedComment)
  );
  const sortedThreads = [...threads].sort((left, right) => {
    const leftPinned = containsPinnedComment(left);
    const rightPinned = containsPinnedComment(right);
    if (leftPinned !== rightPinned) return leftPinned ? -1 : 1;
    const leftTime = new Date(left.created_at).getTime();
    const rightTime = new Date(right.created_at).getTime();
    if (commentSort === 'top') {
      const voteDifference = (right.upvotes - right.downvotes) - (left.upvotes - left.downvotes);
      return voteDifference || rightTime - leftTime;
    }
    if (commentSort === 'trending') {
      const trendScore = comment => {
        const ageHours = Math.max(0, (Date.now() - new Date(comment.created_at).getTime()) / 3600000);
        return (comment.upvotes - comment.downvotes + 1) / Math.pow(ageHours + 2, 0.6);
      };
      return trendScore(right) - trendScore(left) || rightTime - leftTime;
    }
    return rightTime - leftTime;
  });

  if (loading) {
    return <main className="project-page"><p className="state-message">Loading project…</p></main>;
  }
  if (error || !project) {
    return (
      <main className="project-page">
        <section className="project-error">
          <h1>Unavailable</h1>
          <p role="alert">{error || 'This project doesn’t exist or isn’t available to you.'}</p>
          <Link className="button-primary" to="/">Browse</Link>
        </section>
      </main>
    );
  }

  return (
    <main className="project-page">
      {collabOpen && (
        <div
          className="project-settings-backdrop"
          role="presentation"
          onMouseDown={event => {
            if (event.target === event.currentTarget) closeCollab();
          }}
        >
          <section
            className="project-settings-modal project-collab-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="project-collab-title"
          >
            <div className="project-settings-heading">
              <h2 id="project-collab-title">Manage contributors</h2>
              <button
                className="discrete-btn project-settings-close"
                type="button"
                aria-label="Close contributors"
                onClick={closeCollab}
              >
                <svg aria-hidden="true" viewBox="0 0 24 24">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>

            <div className="project-settings-form">
              {currentUserId === project.author_id && (
                <form onSubmit={addContributor}>
                  <label htmlFor="project-collab-username">Add contributor</label>
                  <div className="project-collab-input">
                    <div className="project-collab-input-row">
                      <input
                        id="project-collab-username"
                        type="text"
                        value={contributorUsername}
                        onChange={event => {
                          setContributorUsername(event.target.value);
                          setContributorSuggestions([]);
                          setContributorLookupError('');
                        }}
                        onKeyDown={handleContributorKeyDown}
                        placeholder="@username"
                        autoComplete="off"
                        disabled={collabSaving}
                      />
                      <button className="button-primary" type="submit" disabled={collabSaving}>
                        {collabSaving ? 'Adding…' : 'Add'}
                      </button>
                    </div>
                    {contributorLookupError && (
                      <p className="project-settings-error" role="alert">
                        Couldn’t load username suggestions: {contributorLookupError}
                      </p>
                    )}
                    {contributorSuggestions.length > 0 && (
                      <div className="project-collab-suggestions" role="listbox" aria-label="Username suggestions">
                        {contributorSuggestions.map((profile, index) => (
                          <button
                            aria-selected={index === contributorSuggestionIndex}
                            className={`project-collab-suggestion${index === contributorSuggestionIndex ? ' is-active' : ''}`}
                            type="button"
                            role="option"
                            key={profile.id}
                            onMouseDown={event => event.preventDefault()}
                            onMouseEnter={() => setContributorSuggestionIndex(index)}
                            onClick={() => chooseContributor(profile)}
                          >
                            <ProfileAvatar avatarUrl={profile.avatar_url} size="small" />
                            <span>@{profile.username}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </form>
              )}

              {collabError && <p className="project-settings-error" role="alert">{collabError}</p>}
              {collabStatus && <p className="project-collab-status" role="status">{collabStatus}</p>}

              <div className="project-collab-list" aria-label="Current contributors">
                {contributors.length === 0 ? (
                  <p className="project-collab-empty">No contributors yet.</p>
                ) : contributors.map(contributor => (
                  <div className="project-collab-person" key={contributor.id}>
                    <span>@{contributor.username || 'member'}</span>
                    {(currentUserId === project.author_id || contributor.id === currentUserId) && (
                      <button
                        className="discrete-btn project-collab-remove"
                        type="button"
                        onClick={() => removeContributor(contributor.id)}
                        disabled={collabSaving}
                        aria-label={currentUserId === project.author_id ? `Remove @${contributor.username || 'member'} as a contributor` : 'Leave this project'}
                      >
                        {currentUserId === project.author_id ? 'Remove' : 'Leave'}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </section>
        </div>
      )}

      {settingOpen && (
        <div
          className="project-settings-backdrop"
          role="presentation"
          onMouseDown={event => {
            if (event.target === event.currentTarget) closeSettings();
          }}
        >
          <section
            className="project-settings-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="project-settings-title"
          >
            <div className="project-settings-heading">
              <h2 id="project-settings-title">Project settings</h2>
              <button
                className="discrete-btn project-settings-close"
                type="button"
                aria-label="Close settings"
                onClick={closeSettings}
              >
                <svg aria-hidden="true" viewBox="0 0 24 24">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>

            {currentUserId === project.author_id ? (
              <form className="project-settings-form" onSubmit={saveSettings} noValidate>
                <label htmlFor="project-settings-name">Project title</label>
                <input
                  id="project-settings-name"
                  type="text"
                  value={settingTitle}
                  onChange={event => setSettingTitle(event.target.value)}
                  disabled={settingSaving}
                />

                <div className="project-settings-dimensions">
                  <label htmlFor="project-settings-canvas-width">
                    Canvas width
                    <input
                      id="project-settings-canvas-width"
                      type="number"
                      min={MIN_CANVAS_DIMENSION}
                      max={MAX_CANVAS_DIMENSION}
                      step="1"
                      required
                      value={settingCanvasWidth}
                      onChange={event => setSettingCanvasWidth(event.target.value)}
                      disabled={settingSaving}
                    />
                  </label>
                  <label htmlFor="project-settings-canvas-height">
                    Canvas height
                    <input
                      id="project-settings-canvas-height"
                      type="number"
                      min={MIN_CANVAS_DIMENSION}
                      max={MAX_CANVAS_DIMENSION}
                      step="1"
                      required
                      value={settingCanvasHeight}
                      onChange={event => setSettingCanvasHeight(event.target.value)}
                      disabled={settingSaving}
                    />
                  </label>
                </div>
                <p className="project-settings-dimensions-note">
                  Use values from {MIN_CANVAS_DIMENSION} to {MAX_CANVAS_DIMENSION}px. Sets the JS canvas size or the HTML preview viewport.
                </p>

                <label className="project-settings-visibility">
                  <span>
                    <strong>Published</strong>
                    <small>Allow other users to view this project.</small>
                  </span>
                  <input
                    type="checkbox"
                    checked={settingPublished}
                    onChange={event => setSettingPublished(event.target.checked)}
                  />
                </label>

                <label className="project-settings-visibility">
                  <span>
                    <strong>Project Tags</strong>
                    <small>Tags help other users find your project.</small>
                  </span>
                  <select
                    name="tag"
                    id="tag-select"
                    className="project-tag-select"
                    value={settingTag}
                    onChange={event => setSettingTag(event.target.value)}
                  >
                    <option value="other">Other</option>
                    <option value="game">Game</option>
                    <option value="animation">Animation</option>
                    <option value="graphic">Graphic</option>
                    <option value="simulation">Simulation</option>
                    <option value="mathematics">Mathematics</option>
                    <option value="demo">Demo</option>
                  </select>
                </label>

                {settingError && <p className="project-settings-error" role="alert">{settingError}</p>}

                <div className="project-settings-actions">
                  <button
                    className="project-delete-button"
                    type="button"
                    onClick={deleteProject}
                    disabled={settingSaving || settingDeleting}
                  >
                    {settingDeleting ? 'Deleting…' : 'Delete project'}
                  </button>
                  <button
                    className="button-secondary"
                    type="button"
                    onClick={closeSettings}
                    disabled={settingSaving || settingDeleting}
                  >
                    Cancel
                  </button>
                  <button className="button-primary" type="submit" disabled={settingSaving || settingDeleting}>
                    {settingSaving ? 'Saving…' : 'Save'}
                  </button>
                </div>
              </form>
            ) : (
              <div className="project-settings-form">
                <p>Only the project owner can change project settings.</p>
                <div className="project-settings-actions">
                  <button className="button-secondary" type="button" onClick={closeSettings}>
                    Close
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      <CodeEditor
        project={project}
        setProject={setProject}
        currentUserId={currentUserId}
        openHelpRequests={openHelpRequests}
        openSettings={openSettings}
        openCollab={openCollab}
      />

      <ProjectLowerSection
        isNew={false}
        isPublished={project.is_published}
        identity={{ project, currentUserId, session, profile }}
        starring={{ toggleStar, starSaving, starred }}
        voting={{ voted, voteUpProject }}
        flagging={{ setFlagFormIsOpen }}
        subscribing={{ subscribed, handleSubscribe, setSubscribedAuthorId }}
        tabs={{ projectTab, setProjectTab }}
        discussion={{
          discussionTabs,
          discussionSectionRef,
          discussionTab,
          setDiscussionTab,
          discussionError,
          moderatorError,
          discussionLoadError,
          commentsLoading,
          canStartHelpRequest,
          startDiscussionSignIn,
          commentSort,
          setCommentSort,
          threads,
          sortedThreads,
          commentText,
          setCommentText,
          submittingComment,
          submitComment,
          replyTo,
          setReplyTo,
          replyText,
          setReplyText,
          replyToComment,
          setDiscussionActionError,
          isModerator,
          pendingVote,
          voteOnComment,
          deletingCommentId,
          deleteComment,
          editingCommentId,
          editingCommentText,
          setEditingCommentText,
          submittingEdit,
          submitCommentEdit,
          editComment,
          cancelCommentEdit,
          pendingPinId,
          canPinComments,
          toggleCommentPin,
          userInfoCache,
        }}
        spinOffs={{ hasSpinOffData, spinOffData }}
      />
      {flagFormIsOpen && <FlagForm target={{ ...project }} targetType='program' setFlagFormIsOpen={setFlagFormIsOpen} />}
    </main>
  );
}