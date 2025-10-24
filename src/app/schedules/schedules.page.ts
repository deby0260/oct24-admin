import { Component, OnInit, inject } from '@angular/core';
import { Firestore, collection, collectionData } from '@angular/fire/firestore';
import { DomSanitizer, SafeUrl } from '@angular/platform-browser';
import { Observable, combineLatest, of } from 'rxjs';
import { catchError, map, startWith } from 'rxjs/operators';

type RawSchedule = any;
type RawRegistered = {
  id?: string;
  uid?: string;
  email?: string;
  fullName?: string;
  contactNumber?: string;
  profilePicture?: string;
  photoURL?: string;
  photoUrl?: string;
  avatar?: string;
  image?: string;
  picture?: string;
};
type RawFamily = any;

type Child = { name: string; grade?: string; avatar?: string };
type Fetcher = { name: string; role: 'parent' | 'companion'; avatar?: string; contact?: string };

type ScheduleView = {
  id: string;
  familyName: string;
  date?: string;
  day?: string;
  time?: string;
  createdAt?: string;
  parentName?: string;
  ownerUid?: string;
  ownerName?: string;
  child: Child | null;
  fetcher: Fetcher | null;
  status?: string;   // NEW: display in header
};

@Component({
  selector: 'app-schedules',
  templateUrl: './schedules.page.html',
  styleUrls: ['./schedules.page.scss'],
  standalone: false,
})
export class SchedulesPage implements OnInit {
  private firestore = inject(Firestore);
  private sanitizer = inject(DomSanitizer);

  schedules$!: Observable<ScheduleView[]>;
  loading = true;
  errorMsg: string | null = null;

  ngOnInit() { this.load(); }

  // ---------- helpers ----------
  private first(...vals: any[]): string {
    for (const v of vals) {
      const s = (v ?? '').toString().trim();
      if (s) return s;
    }
    return '';
  }
  private normKey(k: string): string { return (k || '').toLowerCase().replace(/[\u00a0\s._-]+/g, ''); }
  private norm(s?: string) { return (s || '').trim().toLowerCase(); }

  private pickLoose(obj: any, ...cands: string[]): any {
    const direct = this.first(...cands.map(k => obj?.[k]));
    if (direct) return direct;

    const want = cands.map(this.normKey);
    for (const k of Object.keys(obj || {})) {
      const nk = this.normKey(k);
      if (want.includes(nk)) return obj[k];

      // tolerant matches
      if (nk.includes('child') && nk.includes('name')) return obj[k];
      if (nk.includes('child') && (nk.includes('grade') || nk.includes('level'))) return obj[k];
      if (nk.includes('family') && nk.includes('name')) return obj[k];
      if (nk.includes('companion') && nk.includes('name')) return obj[k];
      if (nk.includes('fetcher') && nk.includes('uid')) return obj[k];
      if (nk.includes('parent') && nk.includes('name')) return obj[k];
      if (nk.includes('created') && nk.includes('at')) return obj[k];
      if (nk.includes('status')) return obj[k];
    }
    return '';
  }

  private cleanUrl(u: any): string {
    if (u == null) return '';
    let s = String(u).trim();
    if (!s) return '';
    if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) s = s.slice(1, -1).trim();
    const low = s.toLowerCase();
    if (low === 'null' || low === 'undefined' || low === 'n/a') return '';
    return s;
  }

  private toWhen(v: any): string | undefined {
    if (!v) return undefined;
    if (typeof v?.seconds === 'number') return new Date(v.seconds * 1000).toLocaleString();
    if (v instanceof Date) return v.toLocaleString();
    const s = String(v).trim();
    const m = s.match(/Timestamp\(seconds\s*=\s*(\d+)/i);
    if (m) return new Date(parseInt(m[1], 10) * 1000).toLocaleString();
    const d = new Date(s);
    return isNaN(+d) ? s : d.toLocaleString();
  }

  safeUrl(u?: string | null): SafeUrl | null {
    if (!u) return null;
    return this.sanitizer.bypassSecurityTrustUrl(this.cleanUrl(u));
  }

  // ---------- main load ----------
  private load() {
    const schedulesRef = collection(this.firestore, 'Schedules');

    // IMPORTANT: your user collection is "Registerd" (without the second 'e').
    const regsPrimaryRef   = collection(this.firestore, 'Registerd');
    // Optional fallback if a "Registered" collection also exists:
    const regsFallbackRef  = collection(this.firestore, 'Registered');

    const familiesRef   = collection(this.firestore, 'List Of Families');

    const sched$ = collectionData(schedulesRef, { idField: 'id' }).pipe(catchError(() => of([] as RawSchedule[])));
    const regs1$ = collectionData(regsPrimaryRef, { idField: 'id' }).pipe(catchError(() => of([] as RawRegistered[])));
    const regs2$ = collectionData(regsFallbackRef, { idField: 'id' }).pipe(catchError(() => of([] as RawRegistered[])));
    const fams$  = collectionData(familiesRef,   { idField: 'id' }).pipe(catchError(() => of([] as RawFamily[])));

    this.schedules$ = combineLatest([sched$, regs1$, regs2$, fams$]).pipe(
      map(([rows, regsA, regsB, fams]) => {
        // Merge Registerd + Registered, de-dupe by uid then name
        const regs = [...regsA, ...regsB];
        const regByUid = new Map<string, RawRegistered>();
        const regByName = new Map<string, RawRegistered>();
        for (const r of regs) {
          if (r?.uid) regByUid.set(String(r.uid), r);
          const nm = this.norm(r?.fullName);
          if (nm && !regByName.has(nm)) regByName.set(nm, r);
        }
        const regPic = (r?: RawRegistered) =>
          this.cleanUrl(this.first(r?.profilePicture, r?.photoURL, r?.photoUrl, r?.avatar, r?.image, r?.picture));
        const regContact = (r?: RawRegistered) => this.first(r?.contactNumber);

        // Families lookups
        type FamInfo = { ownerUid?: string; ownerName?: string; creatorName?: string; childName?: string; childAvatar?: string; gradeLevel?: string };
        const famByName = new Map<string, FamInfo>();
        for (const f of fams) {
          const famName = this.pickLoose(f, 'Family Name', 'familyName', 'Family');
          if (!famName) continue;
          const info: FamInfo = {
            ownerUid:   this.pickLoose(f, 'uid', 'ownerUid'),
            ownerName:  this.pickLoose(f, 'Parent Full Name', 'Owner Name', 'ownerName'),
            creatorName:this.pickLoose(f, 'Name of the Creator', 'creatorName'),
            childName:  this.pickLoose(f, 'Childs Name', 'Child Name', 'childName'),
            childAvatar:this.cleanUrl(this.pickLoose(f, 'Child Profile Picture', 'childProfilePicture', 'childPhoto', 'childAvatar')),
            gradeLevel: this.pickLoose(f, 'Grade Level', 'gradeLevel', 'Grade'),
          };
          famByName.set(this.norm(famName), info);
        }

        const views: ScheduleView[] = rows.map((s: RawSchedule) => {
          const familyName = this.first(this.pickLoose(s, 'Family Name', 'familyName', 'Family'));
          const fam = famByName.get(this.norm(familyName)) || null;

          const childName  = this.first(this.pickLoose(s, 'Childs Name', 'Child Name', 'childName'), fam?.childName);
          const childGrade = this.first(this.pickLoose(s, 'Childs Grade', 'grade'), fam?.gradeLevel);
          const childAvatar =
            (fam?.childName && this.norm(fam.childName) === this.norm(childName)) ? fam.childAvatar : (fam?.childAvatar || '');

          const parentName = this.first(this.pickLoose(s, 'Parent Name', 'parentName'), fam?.ownerName, fam?.creatorName);

          const fetcherUid  = this.first(this.pickLoose(s, 'Fetcher UID', 'fetcherUid'));
          const fetcherName = this.first(this.pickLoose(s, 'Companions Name', 'companionName', 'fetcherName'));

          const r = regByUid.get(fetcherUid) || regByName.get(this.norm(fetcherName));
          const fetcherPic = regPic(r);
          const fetcherContact = regContact(r);

          const isParent =
            (!!fam?.ownerUid && fetcherUid && String(fetcherUid) === String(fam.ownerUid)) ||
            (!!parentName && !!fetcherName && this.norm(parentName) === this.norm(fetcherName));

          const fetcher: Fetcher | null =
            (fetcherName || fetcherPic || fetcherContact)
              ? { name: fetcherName || (r?.fullName ?? ''), role: isParent ? 'parent' : 'companion', avatar: fetcherPic, contact: fetcherContact }
              : null;

          const child: Child | null = childName
            ? { name: childName, grade: childGrade || undefined, avatar: childAvatar || undefined }
            : null;

          const status = this.first(this.pickLoose(s, 'Status', 'status'));

          return {
            id: s.id,
            familyName: familyName || 'Unknown Family',
            date: this.first(this.pickLoose(s, 'Date', 'date')),
            day: this.first(this.pickLoose(s, 'Days', 'day')),
            time: this.first(this.pickLoose(s, 'Time', 'time')),
            createdAt: this.toWhen(this.pickLoose(s, 'Created At', 'createdAt')),
            parentName,
            ownerUid: fam?.ownerUid,
            ownerName: fam?.ownerName || fam?.creatorName,
            child,
            fetcher,
            status,
          };
        });

        // Sort newest first by date+time (best effort)
        const toStamp = (d?: string, t?: string) => {
          const s = [d || '', t || ''].join(' ').trim();
          return new Date(s).getTime() || 0;
        };
        return views.sort((a, b) => toStamp(b.date, b.time) - toStamp(a.date, a.time));
      }),
      startWith([] as ScheduleView[]),
      catchError(err => {
        this.errorMsg = err?.message || 'Failed to load schedules.';
        return of([] as ScheduleView[]);
      })
    );

    this.schedules$.subscribe({
      next: () => (this.loading = false),
      error: () => (this.loading = false),
    });
  }

  trackBySchedule = (_: number, s: ScheduleView) => s.id;
}
