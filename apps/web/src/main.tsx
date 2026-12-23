import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import './styles.css';
import './student.css';
import './admin.css';
import './live.css';
import { Shell } from './components/Shell';
import { Loading } from './components/ui';
import { SessionProvider, useSession } from './session';
import { Documents, LegalPages, SignGate } from './pages/Documents';
import { Guardian } from './pages/Guardian';
import { Invite } from './pages/Invite';
import { Join, Login } from './pages/Login';
import { Prepare } from './pages/Prepare';
import { Capture } from './pages/Capture';
import { LessonEditor } from './pages/LessonEditor';
import { LessonPreview } from './pages/LessonPreview';
import { ClassQuiz } from './pages/ClassQuiz';
import { StudentQuiz } from './pages/StudentQuiz';
import { Classes, ClassDetail } from './pages/Classes';
import { Present } from './pages/Present';
import { Groups, GroupDetail } from './pages/Groups';
import { Password } from './pages/Password';
import { People } from './pages/People';
import { Progress } from './pages/Progress';
import { MyClasses, MyClass, MyTasks, MyProgress } from './pages/Student';
import { StudentDaily } from './pages/StudentDaily';
import { StudentHome } from './pages/StudentHome';
import { StudentOpinion } from './pages/StudentOpinion';
import { Today } from './pages/Today';
import { SheetList, SheetPage } from './pages/Library';
import { MyCatchUp } from './components/CatchUp';
import { CatchUpPlan } from './pages/CatchUpPlan';
import { SchoolReport } from './pages/SchoolReport';
import { StudentGoals } from './pages/StudentGoals';
import { StudentProfile } from './pages/StudentProfile';
import { LessonPrint } from './pages/LessonPrint';
import { VocabLab } from './pages/VocabLab';
import { Academy } from './pages/Academy';
import { Curriculum } from './pages/Curriculum';
import { CalendarPage } from './pages/Calendar';
import { MyCalendar } from './pages/StudentV3';
import { Practice } from './pages/Practice';
import { Plan } from './pages/Plan';
import { CloseClass } from './pages/CloseClass';
import { MyFeedback } from './pages/MyFeedback';
import { ClassTools } from './pages/ClassTools';
import { StudentLive } from './pages/StudentLive';
import { Teach } from './pages/Teach';
import { MarkList, StudentList } from './pages/TeacherLists';
import { AdminHome } from './pages/admin/AdminHome';
import { Teachers } from './pages/admin/Teachers';
import { TeacherCard } from './pages/admin/TeacherCard';
import { TeacherAttendance } from './pages/admin/TeacherAttendance';
import { Payroll } from './pages/admin/Payroll';
import { Hiring } from './pages/admin/Hiring';

function Home() {
  const { me } = useSession();
  const role = me?.active?.role;
  if (!role) return <div className="sheet"><h1>No academy yet</h1><p>Your account is not linked to an academy. Ask your academy administrator to add you.</p></div>;
  return <Navigate to={role === 'student' ? '/me' : role === 'admin' ? '/admin' : '/today'} replace />;
}

/** Pages that open with or without an account. */
const OPEN = <><Route path="/join/:code" element={<Join />} /><Route path="/invite/:token" element={<Invite />} /><Route path="/guardian/:token" element={<Guardian />} /><Route path="/legal" element={<LegalPages />} /><Route path="/legal/:slug" element={<LegalPages />} /></>;

function App() {
  const { me, loading } = useSession();
  if (loading) return <main className="page"><Loading /></main>;
  if (!me) return <Routes>{OPEN}<Route path="*" element={<Login />} /></Routes>;
  if (me.mustSign) return <Routes>{OPEN}<Route path="*" element={<SignGate />} /></Routes>;
  return (
    <Routes>
      {OPEN}
      <Route path="/login" element={<Navigate to="/" replace />} />
      <Route path="/classes/:id/present" element={<Present />} />
      <Route path="/classes/:id/teach" element={<Teach />} />
      <Route path="/classes/:id/tools" element={<ClassTools />} />
      <Route path="/classes/:id/quiz" element={<ClassQuiz />} />
      <Route path="/lessons/:id/print" element={<LessonPrint />} />
      <Route element={<Shell />}>
        <Route path="/" element={<Home />} />
        <Route path="/today" element={<Today />} />
        <Route path="/plan" element={<Plan />} />
        <Route path="/mark" element={<MarkList />} />
        <Route path="/students" element={<StudentList />} />
        <Route path="/students/:id" element={<StudentProfile />} />
        <Route path="/students/:id/goals" element={<StudentGoals />} />
        <Route path="/students/:id/catch-up" element={<CatchUpPlan />} />
        <Route path="/me/catch-up" element={<MyCatchUp />} />
        <Route path="/report" element={<SchoolReport />} />
        <Route path="/library" element={<SheetList />} />
        <Route path="/library/:id" element={<SheetPage />} />
        <Route path="/me/vocab" element={<VocabLab />} />
        <Route path="/me/calendar" element={<MyCalendar />} />
        {me.active?.role === 'admin' && <>
          <Route path="/admin" element={<AdminHome />} />
          <Route path="/teachers" element={<Teachers />} />
          <Route path="/teachers/:id" element={<TeacherCard />} />
          <Route path="/attendance" element={<TeacherAttendance />} />
          <Route path="/payroll" element={<Payroll />} />
          <Route path="/hiring" element={<Hiring />} />
        </>}
        <Route path="/academy" element={<Academy />} />
        <Route path="/curriculum" element={<Curriculum />} />
        <Route path="/calendar" element={<CalendarPage />} />
        <Route path="/prepare" element={<Prepare />} />
        <Route path="/prepare/capture" element={<Capture />} />
        <Route path="/lessons/new" element={<LessonEditor />} />
        <Route path="/lessons/:id" element={<LessonEditor />} />
        <Route path="/lessons/:id/preview" element={<LessonPreview />} />
        <Route path="/classes" element={<Classes />} />
        <Route path="/classes/:id" element={<ClassDetail />} />
        <Route path="/classes/:id/close" element={<CloseClass />} />
        <Route path="/feedback" element={<MyFeedback />} />
        <Route path="/groups" element={<Groups />} />
        <Route path="/groups/:id" element={<GroupDetail />} />
        <Route path="/documents" element={<Documents />} />
        <Route path="/password" element={<Password />} />
        <Route path="/people" element={<People />} />
        <Route path="/progress" element={<Progress />} />
        <Route path="/me" element={<StudentHome />} />
        <Route path="/me/live" element={<StudentLive />} />
        <Route path="/me/opinion/:id" element={<StudentOpinion />} />
        <Route path="/me/classes" element={<MyClasses />} />
        <Route path="/me/classes/:id" element={<MyClass />} />
        <Route path="/me/tasks" element={<MyTasks />} />
        <Route path="/me/quiz/:id" element={<StudentQuiz />} />
        <Route path="/me/daily" element={<StudentDaily />} />
        <Route path="/me/practice" element={<Practice />} />
        <Route path="/me/practice/:id" element={<Practice />} />
        <Route path="/me/progress" element={<MyProgress />} />
        <Route path="*" element={<div className="sheet"><h1>Page not found</h1><p><a href="/">Go to your start page</a></p></div>} />
      </Route>
    </Routes>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode><BrowserRouter><SessionProvider><App /></SessionProvider></BrowserRouter></StrictMode>,
);
