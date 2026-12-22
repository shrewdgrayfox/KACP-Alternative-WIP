
import { useState } from 'react'
import { Link } from 'react-router-dom'

import ProfileAvatar from '../../components/ProfileAvatar'
import EditButton from "./buttons/EditButton";
import RoleBadges from '../../components/RoleBadges'
import SubscribeButton from './buttons/SubscribeButton'
import FlagForm from '../../components/FlagForm'
import FlagIcon from '@mui/icons-material/Flag';

function SubscriberIcon({ subscribers }) {
	return (
		<div className='profile-subscribers'>
			<span className='material-symbols-outlined'>group</span>
			<span className='subscribers-count'>{subscribers}</span>
		</div>
	)
}

export default function ProfileHero ({ data }) {
	const [flagFormOpen, setFlagFormOpen] = useState(false);
	const {
		session,
		profile,
		isOwnProfile,
		subscribers,
		subscribed,
		subscribeToProfile,
	} = data;

	return (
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
					<SubscribeButton isOwnProfile={isOwnProfile} subscribed={subscribed} subscribers={subscribers} handleSubscribe={subscribeToProfile} />
					{isOwnProfile && <Link className="button-secondary" to={`/subscriptions/${profile.id}`}>Your subscriptions</Link>}
					{session?.user.id !== profile.id &&
						<button className='report-user' onClick={() => setFlagFormOpen(true)}><FlagIcon /> Report User</button>
					}
				</div>
			</div>
			
			<EditButton session={session} profile={profile} />
			{flagFormOpen && <FlagForm targetType='user' target={profile} setFlagFormIsOpen={setFlagFormOpen} />}
		</section>
	)
}