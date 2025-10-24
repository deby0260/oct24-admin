import { Component, OnInit, inject } from '@angular/core';
import { Firestore, collection, collectionData } from '@angular/fire/firestore';
import { DomSanitizer, SafeUrl } from '@angular/platform-browser';
import { Observable, combineLatest, of } from 'rxjs';
import { catchError, map, startWith } from 'rxjs/operators';

type RawAlert = any;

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
type Fetcher = { name: string; contact?: string; avatar?: string; role: 'parent' | 'companion' };

type AlertView = {
  id: string;
  familyName?: string;
  emergencyType?: string;
  status?: string;
  resolved?: boolean;
  alertTime?: string;
  location?: string;
  // enriched:
  ownerName?: string;
  children: Child[];
  fetchers: Fetcher[];
  triggeredBy?: string;
  triggeredById?: string;
  totals?: { children?: number; fetchers?: number; members?: number };
  deviceInfo?: string;
};

@Component({
  selector: 'app-panic-alert',
  templateUrl: './panic-alert.page.html',
  styleUrls: ['./panic-alert.page.scss'],
  standalone: false,
})
export class PanicAlertPage implements OnInit {
  private firestore = inject(Firestore);
  private sanitizer = inject(DomSanitizer);

  alerts$!: Observable<AlertView[]>;
  loading = true;
  errorMsg: string | null = null;

  ngOnInit() { this.load(); }

  // ---------------- helpers ----------------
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
      if (nk.includes('child') && nk.includes('name')) return obj[k];
      if (nk.includes('fetch') && nk.includes('name')) return obj[k];
      if (nk.includes('fetch') && (nk.includes('contact') || nk.includes('number'))) return obj[k];
      if (nk.includes('fetch') && (nk.includes('profile') || nk.includes('photo') || nk.includes('avatar'))) return obj[k];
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

  private csv(v: any): string[] {
    if (Array.isArray(v)) return v.map(x => String(x).trim()).filter(Boolean);
    const s = String(v || '').trim();
    if (!s) return [];
    return s.split(',').map(x => x.trim()).filter(Boolean);
  }

  /** Extract every full data URL (handles the comma after `base64,`) */
  private extractDataUrls(v: any): string[] {
    if (Array.isArray(v)) return v.map(x => this.cleanUrl(x)).filter(Boolean);
    const s = String(v || '').trim();
    if (!s) return [];
    const re = /data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+/g;
    const hits = s.match(re) || [];
    if (hits.length) return hits.map(h => this.cleanUrl(h));
    if (s.startsWith('http')) return s.split(/[,\s]+/).map(x => this.cleanUrl(x)).filter(Boolean);
    return [];
  }

  private toBool(v: any): boolean {
    if (typeof v === 'boolean') return v;
    const s = String(v ?? '').trim().toLowerCase();
    return s === 'true' || s === '1' || s === 'yes';
  }

  /** Timestamp object, Date, ISO, or "Timestamp(seconds=...,...)" */
  private toWhen(v: any): string {
    if (!v) return '';
    if (typeof v?.seconds === 'number') return new Date(v.seconds * 1000).toLocaleString();
    if (v instanceof Date) return v.toLocaleString();
    const s = String(v).trim();
    const m = s.match(/Timestamp\(seconds\s*=\s*(\d+)/i);
    if (m) return new Date(parseInt(m[1], 10) * 1000).toLocaleString();
    const d = new Date(s);
    return isNaN(+d) ? s : d.toLocaleString();
  }

  safeUrl(u?: string): SafeUrl | null {
    if (!u) return null;
    return this.sanitizer.bypassSecurityTrustUrl(this.cleanUrl(u));
  }

  // --------------- main load ---------------
  private load() {
    const alertsRef     = collection(this.firestore, 'Panic Alert');
    const registeredRef = collection(this.firestore, 'Registered');
    const familiesRef   = collection(this.firestore, 'List Of Families');

    const alerts$ = collectionData(alertsRef,     { idField: 'id' }).pipe(catchError(() => of([] as RawAlert[])));
    const regs$   = collectionData(registeredRef, { idField: 'id' }).pipe(catchError(() => of([] as RawRegistered[])));
    const fams$   = collectionData(familiesRef,   { idField: 'id' }).pipe(catchError(() => of([] as RawFamily[])));

    this.alerts$ = combineLatest([alerts$, regs$, fams$]).pipe(
      map(([rows, regs, fams]) => {
        // Registered lookups
        const byName    = new Map<string, RawRegistered>();
        const byContact = new Map<string, RawRegistered>();
        for (const r of regs) {
          const name = this.norm(r.fullName);
          if (name) byName.set(name, r);
          const contact = (r.contactNumber || '').trim();
          if (contact) byContact.set(contact, r);
        }
        const regPic = (r?: RawRegistered) => this.cleanUrl(this.first(r?.profilePicture, r?.photoURL, r?.photoUrl, r?.avatar, r?.image, r?.picture));
        const regContact = (r?: RawRegistered) => this.first(r?.contactNumber);

        // Families lookups (owner, child, grade, child photo)
        type FamInfo = { ownerName?: string; creatorName?: string; gradeLevel?: string; childName?: string; childAvatar?: string };
        const famByName = new Map<string, FamInfo>();
        for (const f of fams) {
          const famName    = this.pickLoose(f, 'Family Name', 'familyName', 'Family') || '';
          if (!famName) continue;
          const info: FamInfo = {
            ownerName:   this.pickLoose(f, 'Parent Full Name', 'Owner Name', 'ownerName'),
            creatorName: this.pickLoose(f, 'Name of the Creator', 'creatorName'),
            gradeLevel:  this.pickLoose(f, 'Grade Level', 'gradeLevel', 'Grade'),
            childName:   this.pickLoose(f, 'Childs Name', 'Child Name', 'childName'),
            childAvatar: this.cleanUrl(this.pickLoose(f, 'Child Profile Picture', 'childProfilePicture', 'childPhoto', 'childAvatar')),
          };
          famByName.set(this.norm(famName), info);
        }

        const views: AlertView[] = rows.map((a: RawAlert) => {
          const familyName   = this.pickLoose(a, 'familyName', 'Family Name');
          const famInfo      = famByName.get(this.norm(familyName));
          const ownerName    = this.first(famInfo?.ownerName, famInfo?.creatorName, this.pickLoose(a, 'Parents Name', 'parentName'));

          const emergency    = this.pickLoose(a, 'emergencyType', 'Emergency Type');
          const status       = this.pickLoose(a, 'status');
          const resolved     = this.toBool(this.pickLoose(a, 'resolved'));
          const when         = this.toWhen(this.pickLoose(a, 'alertTime', 'createdAt'));
          const location     = this.pickLoose(a, 'location');
          const triggeredBy  = this.pickLoose(a, 'alertTriggeredBy');
          const triggeredById= this.pickLoose(a, 'alertTriggeredById', 'uid of the Parent', 'parentUid', 'parentId');

          // Build children with grade and photo (from List Of Families)
          const childNames  = this.csv(this.pickLoose(a, 'Childs Name', 'children', 'childNames', 'childrenNames'));
          const children: Child[] = childNames.map(name => ({
            name,
            grade: famInfo?.gradeLevel || undefined,
            avatar: (famInfo?.childName && this.norm(famInfo.childName) === this.norm(name))
              ? famInfo.childAvatar
              : famInfo?.childAvatar // if only one photo, show it for all
          }));

          // Fetchers: names/contacts/photos, add role
          const fetcherNames = this.csv(this.pickLoose(a, 'Fetchers Name', 'fetchersName', 'fetchersNames'));
          const fetcherNums  = this.csv(this.pickLoose(a, 'Fetchers Contact Number', 'fetchersContact'));
          const fetcherPics  = this.extractDataUrls(this.pickLoose(a, 'Fetchers Profile', 'fetchersProfile', 'fetcherPhotos', 'fetcherAvatars'));

          const fetchers: Fetcher[] = fetcherNames.map((n, i) => {
            const name = n;
            let contact = fetcherNums[i] || fetcherNums[0] || '';
            let avatar  = fetcherPics[i] || fetcherPics[0] || '';

            // Backfill from Registered by contact or name
            const r = (contact && byContact.get(contact)) || byName.get(this.norm(name));
            if (!avatar && r) avatar = regPic(r);
            if (!contact && r) contact = regContact(r) || contact;

            const isParent = !!ownerName && this.norm(name) === this.norm(ownerName);
            const role: 'parent' | 'companion' = isParent ? 'parent' : 'companion';

            return { name, contact, avatar, role };
          });

          const totals = {
            children: Number(this.pickLoose(a, 'totalChildren')) || undefined,
            fetchers: Number(this.pickLoose(a, 'totalFetchers')) || undefined,
            members:  Number(this.pickLoose(a, 'totalFamilyMembers')) || undefined,
          };

          return {
            id: a.id,
            familyName,
            emergencyType: emergency,
            status,
            resolved,
            alertTime: when,
            location,
            ownerName,
            children,
            fetchers,
            triggeredBy,
            triggeredById,
            totals,
            deviceInfo: this.pickLoose(a, 'deviceInfo'),
          };
        });

        // newest first
        const toDate = (s?: string) => (s ? new Date(s) : new Date(0));
        return views.sort((a, b) => +toDate(b.alertTime) - +toDate(a.alertTime));
      }),
      startWith([] as AlertView[]),
      catchError(err => {
        this.errorMsg = err?.message || 'Failed to load panic alerts.';
        return of([] as AlertView[]);
      })
    );

    this.alerts$.subscribe({
      next: () => (this.loading = false),
      error: () => (this.loading = false),
    });
  }

  trackByAlert = (_: number, a: AlertView) => a.id;
}
