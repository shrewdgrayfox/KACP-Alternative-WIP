import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/AuthContext'
import { useNavigate } from 'react-router-dom'

const FlagForm = ({ target, targetType, setFlagFormIsOpen }) => {
    const reasons = {
        "AI-Generated" : "The user created all or a majority of the program with artificial intelligence",
        "Plagarism" : "The user copied all or a majority of the program from another user without proper credits",
        "Offensive" : `The ${targetType} targets and insults a specific group due to race, gender, sexual orientation, religion, etc.`,
        "Off-Topic" : `The ${targetType} instigates unnecessary conflicts, or is too personal or unhelpful to be considered appropriate`,
        "Invasive" : `The ${targetType} attempts to intefere with user information (e.g. delete projects, edit usernames, etc.)`,
        "Pleading" : "The user requests other users to vote up the program or has agreements with other users to exchange votes",
        "Other" : ""
    };

    const [reason, setReason] = useState("AI-Generated");
    const [description, setDescription] = useState(reasons[reason]);
    const [notes, setNotes] = useState("");
    const [customReason, setCustomReason] = useState(null);
    const [error, setError] = useState("");

    const { session } = useAuth();

    const navigate = useNavigate();
    if (!session?.user.id) {
        navigate('/login');
        return;
    }

    const sendFlag = async (e) => {
        e.preventDefault();

        try {
            const { error: submitError } = await supabase.from("reports")
                .insert([{
                    reporter_id: session.user.id,
                    reason: reason !== 'Other' ? reason : customReason,
                    notes,
                    status: "unresolved",
                    target_type: targetType,
                    target_id: target.id,
                }]);
            if (submitError){
                console.error(submitError)
                setError(submitError);
            } else {
                console.log("Successfully submitted report! Thank you!")
                setFlagFormIsOpen(false);
            }
        } catch (err) {
            console.error(err);
            setError(err);
        } finally {
            setFlagFormIsOpen(false);
        }
    };

    const updateReason = (newReason) => {
        setReason(newReason);
        setDescription(reasons[newReason]);
    };

    return (
        <div className='flag-form-cover'>
            <form className='flag-form' onSubmit={sendFlag}>
                <button type="button" className='close-flag-form' aria-label="Close report form"
                    onClick={() => setFlagFormIsOpen(false)}>
                    <svg xmlns="http://w3.org" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="var(--muted)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                        <line x1="18" y1="6" x2="6" y2="18"></line>
                        <line x1="6" y1="6" x2="18" y2="18"></line>
                    </svg>
                </button>
                <h2>Flag {target.title ?? target.username ?? "UNKNOWN TARGET"}</h2>
                <p>
                    If this {targetType} broke the guidelines, 
                    please report down below
                </p>

                <h3>Reason</h3>
                <select onChange={(e) => updateReason(e.target.value)}>
                    {Object.keys(reasons).map((key, index) => (
                        <option key={index}>{key}</option>
                    ))}
                </select>
                {description && <p className='reason-description'>{description}</p>}
                
                {reason === "Other" && (
                    <input placeholder='State your custom reason here (e.g underage user, harrassment, phishing...)'
                        onChange={(e) => setCustomReason(e.target.value)}
                        required={reason === "Other"}></input>
                )}

                <label htmlFor="notes">Provide additional details down below (optional):</label>
                <textarea onChange={(e) => setNotes(e.target.value)}></textarea>

                <button type='submit'>Submit Flag</button>
                
                {error && <p className="project-settings-error">{error.message ?? error}</p>}
            </form>
        </div>
    );
};

export default FlagForm;