/**
 * todo:
    - look up individual users
    - search up comments
    - suspend [DONE] / ban
    - hide comments
**/
// a "target" refers to the program, user, or post being resolved

import { useState, useEffect } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/AuthContext'
import ProfileAvatar from '../components/ProfileAvatar'
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';

const VerificationPopup = ({ actionName, action, setVerifyOpen }) => {
    return (
        <section className='mod-action-verify-cover'>
            <h1>Are you sure you want to proceed ({actionName})?</h1>
            <div>
                <button className='verify-cancel' onClick={() => setVerifyOpen(false)}>Cancel</button>
                <button className='verify-confirm' onClick={() => action()}>Yes, {actionName}</button>
            </div>
        </section>
    );
};

const ResolveForm = ({ report, target, setResolveFormOpen }) => {
    const [verifyOpen, setVerifyOpen] = useState(false);
    const [action, setAction] = useState('dismiss');


    const { session } = useAuth();
    const aggressiveResolveStatus = {
        "program": "hidden",
        "user": "suspended",
        "comment": "deleted",
    };
    const resolveReport = async (status) => {
        const { error: resolveError } = await supabase.from('reports')
            .update({
                status: `resolved:${status}`,
                resolved_by: session.user.id,
                resolved_at: Date.now(),
            })
            .eq('id', report.id);
        if (error) {
            console.error(resolveError);
            return;
        }
        console.log("Report resolved successfully!")
    };
    const hideProgram = async (id) => {
        const { error: hideError } = await supabase.from('projects')
            .update({
                'is_published': false,
                'is_hidden': false,
                updated_at: new Date().toISOString()
            })
            .eq('id', id);

        if (hideError) {
            console.error(hideError);
            return;
        }
        console.log("Hid program successfully!");
        setResolveFormOpen(false);
    };
    const punishUser = async (id, newStanding) => {
        const { error } = await supabase.rpc('set_user_standing', {
            target_id: id,
            new_standing: newStanding,
        });
        if (error) console.error(error);
    };
    const dismissReport = async (id) => {
        const { error: dismissError } = await supabase.from('reports')
            .update({ status: 'resolved:dismissed' })
            .eq('id', id);
        if (dismissError) {
            console.error(dismissError);
            return;
        }
    };

    const baseURL = `${import.meta.env.BASE_URL}app/#/`;
    const targetHref = report.target_type === 'program'
        ? `${baseURL}project/${report.target_id}`
        : report.target_type === 'user'
          ? `${baseURL}profile/${report.target_id}`
          : null;
    const targetName = target.title ?? target.username ?? 'Reported content';
    return (
        <section className='resolve-form-cover'>
            <div className='resolve-form'>
                <button type="button" className='close-resolve-form' aria-label="Close resolve report dialog"
                    onClick={() => setResolveFormOpen(false)}>
                    <svg xmlns="http://w3.org" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="var(--muted)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                        <line x1="18" y1="6" x2="6" y2="18"></line>
                        <line x1="6" y1="6" x2="18" y2="18"></line>
                    </svg>
                </button>
                <h2>Resolve report on {report.target_type}
                    {' '}{targetHref
                        ? <a target="_blank" rel="noreferrer" href={targetHref}>{targetName}</a>
                        : targetName}
                    <span style={{ color: "var(--muted)", fontSize: "0.7rem" }}><br></br>Report ID: {report.id}</span>
                </h2>
                <h4>{report.profiles.username} reported for <span style={{ color: "var(--primary)" }}>{report.reason}</span></h4>
                <i style={{ color: "var(--muted)", marginBottom: "1rem" }}>{report.notes || "They did not provide any additional reasoning"}</i>
                {report.target_type === 'user' &&
                    <i style={{ color: "var(--muted)", marginBottom: "1rem" }}>Recommended action:
                        {' '}<span style={{ fontWeight: 'bold' }}>
                            {target.standing === 'outstanding' ? 'Suspend' : (target.standing === 'suspended' || target.standing === 'banned' ? 'Ban' : 'Suspend')}
                        </span>
                    </i>}
                <div className='resolve-options'>
                    <button className='resolve-dismiss'
                        onClick={() => {
                            setVerifyOpen(true);
                            setAction(() => dismissReport(target.id));
                        }}>
                        Dismiss
                    </button>
                    {report.target_type === "program" &&
                        <button onClick={() => hideProgram(target.id)}>
                            Hide Program
                        </button>
                    }
                    {report.target_type === "user" && (
                        <>
                            <button onClick={() => punishUser(target.id, 'suspended')}>
                                Suspend User
                            </button>
                            <button onClick={() => punishUser(target.id, 'banned')}>
                                Ban User
                            </button>
                        </>
                    )}
                </div>
            </div>
        </section>
    );
};

const reportsPerPage = 20;
const ModCenter = () => {
    const [reports, setReports] = useState([]);
    const [targets, setTargets] = useState([]); // Reported users, programs, or comments
    const [error, setError] = useState("");
    const [resolveFormOpen, setResolveFormOpen] = useState(false);
    const [selectedReportIndex, setSelectedReportIndex] = useState(0);
    const [curPage, setCurPage] = useState(0);
    const [totalReports, setTotalReports] = useState(0);
    const [inputPage, setInputPage] = useState(curPage);
    const [category, setCategory] = useState('program');
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        setCurPage(0);
        setInputPage(0);
    }, [category]);
    useEffect(() => {
        const fetchReports = async () => {
            try {
                setLoading(true);
                const from = curPage * reportsPerPage;
                const to = from + reportsPerPage - 1;
                const { data, count, error: fetchError } = await supabase.from("reports")
                    .select("*, profiles!reports_reporter_id_fkey(*)", { count: 'exact' })
                    .eq('target_type', category)
                    .order('created_at', { ascending: false })
                    .range(from, to);
                if (fetchError) {
                    setError(fetchError);
                    console.error(fetchError);
                    return;
                }

                const fetchedTargets = await Promise.all(data.map((report) => fetchTarget(report.target_type, report.target_id)));
                setTargets(fetchedTargets);
                setTotalReports(count ?? 0);
                setInputPage(curPage);
                setLoading(false);
                setReports(data);
                setError("");
            } catch (err) {
                setError(err);
                console.error(err);
            }
        };
        fetchReports()
    }, [curPage, category]);

    const fetchTarget = async (targetType, targetId) => {
        try {
            let data = [];
            let fetchError = "";
            switch (targetType) {
                case 'program':
                    const { data: programData, error: fetchProgramError } = await supabase.from('projects')
                        .select('*')
                        .eq('id', targetId);

                    if (fetchProgramError) {
                        console.error(fetchProgramError)
                        return [];
                    }
                    data = programData;
                    break;
                case 'user':
                    const { data: userData, error: fetchUserError } = await supabase.from('profiles')
                        .select('*')
                        .eq('id', targetId);
                    if (fetchUserError) {
                        console.error(fetchUserError)
                        return [];
                    }
                    data = userData;
                    break;
                case 'post':
                    const { data: postData, error: fetchPostError } = await supabase.from('project_comments')
                        .select('*')
                        .eq('id', targetId);
                    if (fetchPostError) {
                        console.error(fetchPostError)
                        return [];
                    }
                    data = postData;
                    break;
            }
            return data;
        } catch (err) {
            console.error(err)
        }
    };

    const LoadingScreen = <div style={{ display: "flex", justifyContent: "center", alignItems: "center", height: "30vh" }}>
        <h1 style={{ color: "var(--muted)" }}>Loading...</h1>
    </div>;

    return (
        <main className='mod-center'>
            <nav className='mod-center-nav'>
                <h1>Mod Center</h1>
                <hr />
                <h2 aria-selected={category === 'program'} onClick={() => setCategory('program')}>Programs</h2>
                <h2 aria-selected={category === 'user'} onClick={() => setCategory('user')}>Users</h2>
                <h2 aria-selected={category === 'post'} onClick={() => setCategory('post')}>Posts</h2>
            </nav>
            <section>
                <h2>{category[0].toUpperCase() + category.slice(1)} Reports</h2>
                {loading && LoadingScreen}
                {error && <p className="state-error">{error.message ?? error}</p>}
                <div className='reports-wrapper'>
                    {reports.map((report, index) => {
                        const reporterProfile = report.profiles;
                        const target = targets[index]?.[0];
                        const targetHref = report.target_type === 'program'
                            ? `${import.meta.env.BASE_URL}app/#/project/${report.target_id}`
                            : report.target_type === 'user'
                              ? `${import.meta.env.BASE_URL}app/#/profile/${report.target_id}`
                              : null;
                        const targetName = target.title ?? target.username ?? 'Reported content';
                        // console.log(target)
                        return (
                            <div key={report.id} className='report-log'>
                                <div className='report-log-title'>
                                    <ProfileAvatar avatarUrl={reporterProfile.avatar_url} />
                                    <h3>
                                        <a href={`${import.meta.env.BASE_URL}app/#/profile/${report.reporter_id}`}>{reporterProfile.username}</a>
                                        {' '}reported on {report.target_type}{' '}
                                        {targetHref
                                            ? <a target="_blank" rel="noreferrer" href={targetHref}>{targetName}</a>
                                            : targetName}
                                    </h3>
                                </div>
                                <h4>Reason: <span style={{ color: "var(--primary)", fontWeight: "normal" }}>{report.reason}</span></h4>
                                <p><span style={{ fontWeight: "bold" }}>Additional Info</span>: {report.notes ?? "None provided"}</p>
                                <div className='report-actions'>
                                    <button onClick={() => {
                                        setResolveFormOpen(true);
                                        setSelectedReportIndex(index);
                                    }}>
                                        Resolve
                                    </button>
                                </div>
                            </div>
                        );
                    })}
                </div>

                {loading && totalReports > 12 && LoadingScreen}
                <div className='reports-nav'>
                    <button onClick={() => setCurPage(cur => Math.max(cur - 1, 0))}
                        disabled={curPage === 0}>
                        <ArrowBackIcon />
                    </button>
                    <p>Page </p>
                    <input
                        type='number'
                        min={1}
                        value={inputPage}
                        max={Math.floor(totalReports / reportsPerPage) - 1}
                        onChange={(e) => setInputPage(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                                setCurPage(e.target.value);
                            }
                        }} />
                    <p>of {Math.floor(totalReports / reportsPerPage)}</p>
                    <button onClick={() => setCurPage(cur => Math.min(cur + 1, Math.floor(totalReports / reportsPerPage)))}
                        disabled={curPage === Math.floor(totalReports / reportsPerPage)}>
                        <ArrowForwardIcon />
                    </button>
                </div>
            </section>
            {resolveFormOpen &&
                reports.length > 0 &&
                targets.length > 0 &&
                <ResolveForm report={reports[selectedReportIndex]} target={targets[selectedReportIndex][0]} setResolveFormOpen={setResolveFormOpen} />}
        </main>
    );
};

export default ModCenter;