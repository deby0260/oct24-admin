import { Component, OnInit, inject } from '@angular/core';
import { Firestore, collection, collectionData, doc, updateDoc } from '@angular/fire/firestore';
import { DomSanitizer, SafeUrl } from '@angular/platform-browser';
import { AlertController, ToastController } from '@ionic/angular';
import { Observable, combineLatest, of } from 'rxjs';
import { catchError, map, startWith } from 'rxjs/operators';

type RawFamilyDoc = any;

type RawJoinDoc = {
  id?: string;
  familyName?: string;
  requesterName?: string;
  requesterEmail?: string;
  requesterContact?: string;
  requesterId?: string;               // may be Firebase auth uid
  requesterProfilePicture?: string;
  status?: 'approved' | 'pending' | 'rejected' | string;
};

type RawRegisterd = {
  id?: string;
  uid?: string;
  email?: string;
  fullName?: string;
  contactNumber?: string;
  profilePicture?: string; // data:image/... or https
  photoURL?: string;
  photoUrl?: string;
  avatar?: string;
  image?: string;
  picture?: string;
};

type MemberRole = 'parent' | 'companion' | 'pending';

type Member = {
  name: string;
  contact?: string;
  role: MemberRole;
  avatar?: string;
  uid?: string;  // Add UID to prevent duplicates
};

type ScheduleItem = {
  id: string;
  date?: string;
  day?: string;
  time?: string;
  createdAt?: string;
  parentName?: string;
  childName?: string;
  childGrade?: string;
  childAvatar?: string;
  fetcherName?: string;
  fetcherRole?: 'parent' | 'companion';
  fetcherAvatar?: string;
  fetcherContact?: string;
  status?: string;
};

type FamilyView = {
  familyName: string;
  docId?: string;
  creatorName?: string;
  ownerName?: string;
  ownerContact?: string;
  ownerAvatar?: string;
  gradeLevel?: string;
  childName?: string;
  childAvatar?: string;
  childVerified?: boolean;  // Child verification status
  membersApproved: Member[];
  membersPending: Member[];
  schedules: ScheduleItem[];  // Add schedules for this family
};

@Component({
  selector: 'app-family-list',
  templateUrl: 'family-list.page.html',
  styleUrls: ['family-list.page.scss'],
  standalone: false,
})
export class FamilyListPage implements OnInit {
  private firestore = inject(Firestore);
  private sanitizer = inject(DomSanitizer);
  private alertCtrl = inject(AlertController);
  private toastCtrl = inject(ToastController);

  families$!: Observable<FamilyView[]>;
  loading = true;
  errorMsg: string | null = null;

  // Search functionality
  searchTerm = '';
  filteredFamilies$!: Observable<FamilyView[]>;
  allFamilies: FamilyView[] = [];

  // Family selection for schedules view
  selectedFamily: FamilyView | null = null;

  ngOnInit() {
    this.load();
    this.setupSearch();
  }

  private first(...vals: any[]): string {
    for (const v of vals) {
      const s = (v ?? '').toString().trim();
      if (s) return s;
    }
    return '';
  }

  private normKey(k: string): string {
    return (k || '').toLowerCase().replace(/[\u00a0\s._-]+/g, '');
  }

  private pickLoose(obj: any, ...candidates: string[]): any {
    const direct = this.first(...candidates.map(k => obj?.[k]));
    if (direct) return direct;

    const want = candidates.map(this.normKey);
    for (const k of Object.keys(obj || {})) {
      const nk = this.normKey(k);
      if (want.includes(nk)) return obj[k];

      // child / grade variants
      if (want.some(w => (w === 'childsname' || w === 'childname') && (nk === 'childsname' || nk === 'childname'))) {
        return obj[k];
      }
      if (want.some(w =>
        (w === 'childprofilepicture' || w === 'childprofilepic' || w === 'childphoto' || w === 'childavatar') &&
        (nk.includes('child') && (nk.includes('profile') || nk.includes('photo') || nk.includes('avatar')))
      )) {
        return obj[k];
      }
      if (want.some(w => (w === 'gradelevel' || w === 'grade') && nk.replace('level','') === 'grade')) {
        return obj[k];
      }
    }
    return '';
  }

  private cleanUrl(u: any): string {
    if (u == null) return '';
    let s = String(u).trim();
    if (!s) return '';
    if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
      s = s.slice(1, -1).trim();
    }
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

  private extractMemberUid(joinRequest: any, registeredUser?: any): string {
    // Priority: requesterId from join request, then uid from registered user
    const requesterId = (joinRequest?.requesterId || '').trim();
    const regUid = (registeredUser?.uid || '').trim();
    return requesterId || regUid || '';
  }

  private load() {
    const famRef  = collection(this.firestore, 'List Of Families');
    const joinRef = collection(this.firestore, 'Join Requests');
    const regRef  = collection(this.firestore, 'Registerd'); // <-- correct collection name
    const schedRef = collection(this.firestore, 'Schedules');
    const studentDataRef = collection(this.firestore, 'StudentData'); // <-- new StudentData collection

    const families$ = collectionData(famRef,  { idField: 'id' }) as Observable<RawFamilyDoc[]>;
    const joins$    = collectionData(joinRef, { idField: 'id' }) as Observable<RawJoinDoc[]>;
    const regs$     = collectionData(regRef,  { idField: 'id' }) as Observable<RawRegisterd[]>;
    const scheds$   = collectionData(schedRef, { idField: 'id' }) as Observable<any[]>;
    const studentData$ = collectionData(studentDataRef, { idField: 'id' }) as Observable<any[]>;

    const norm = (s?: string) => (s || '').trim().toLowerCase();
    const keyOf = (s?: string) => this.normKey(s || '');

    this.families$ = combineLatest([
      families$.pipe(catchError(() => of([] as RawFamilyDoc[]))),
      joins$.pipe(catchError(() => of([] as RawJoinDoc[]))),
      regs$.pipe(catchError(() => of([] as RawRegisterd[]))),
      scheds$.pipe(catchError(() => of([] as any[]))),
      studentData$.pipe(catchError(() => of([] as any[]))),
    ]).pipe(
      map(([familiesRaw, joinsRaw, regsRaw, schedsRaw, studentDataRaw]) => {
        // Build lookup from Registerd
        const byEmail = new Map<string, RawRegisterd>();
        const byUid   = new Map<string, RawRegisterd>();
        const byName  = new Map<string, RawRegisterd>();
        for (const r of regsRaw || []) {
          const email = (r.email || '').trim().toLowerCase();
          if (email) byEmail.set(email, r);
          const uid = (r.uid || '').trim();
          if (uid) byUid.set(uid, r);
          const name = norm(r.fullName);
          if (name) byName.set(name, r);
        }
        const regPic = (r?: RawRegisterd) =>
          this.cleanUrl(this.first(r?.profilePicture, r?.photoURL, r?.photoUrl, r?.avatar, r?.image, r?.picture));
        const regContact = (r?: RawRegisterd) => this.first(r?.contactNumber);

        const byKey = new Map<string, FamilyView>();
        const getOrCreate = (displayName: string) => {
          const k = keyOf(displayName);
          const existing = byKey.get(k);
          if (existing) return existing;
          const fresh: FamilyView = {
            familyName: displayName,
            docId: undefined,
            creatorName: '',
            ownerName: 'Unknown',
            ownerContact: '',
            ownerAvatar: '',
            gradeLevel: '',
            childName: '',
            childAvatar: '',
            childVerified: false,  // Default to unverified
            membersApproved: [],
            membersPending: [],
            schedules: [],  // Initialize empty schedules
          };
          byKey.set(k, fresh);
          return fresh;
        };

        // 0) Process StudentData first - create families from student records
        for (const student of studentDataRaw) {
          const guardianName = student?.guardianName || '';
          const studentName = student?.fullName || '';
          const gradeLevel = student?.gradeLevel || '';
          const profilePicture = student?.profilePicture || '';
          const guardianEmail = student?.guardianEmail || '';
          const guardianContact = student?.guardianContact || '';

          if (!guardianName || !studentName) continue;

          // Extract last name from guardian name
          const guardianLastName = guardianName.split(' ').pop() || guardianName;

          // Use guardian last name as family name
          const v = getOrCreate(guardianLastName);
          v.familyName = guardianLastName;
          v.ownerName = guardianName;
          v.ownerContact = guardianContact;
          v.childName = studentName;
          v.childAvatar = this.cleanUrl(profilePicture);
          v.gradeLevel = gradeLevel;

          // Add guardian as parent member if not already present
          const guardianUid = `guardian_${guardianEmail}`;
          const existingGuardian = v.membersApproved.find(m => m.uid === guardianUid || norm(m.name) === norm(guardianName));
          if (!existingGuardian) {
            v.membersApproved.unshift({
              name: guardianName,
              contact: guardianContact,
              role: 'parent',
              avatar: '',
              uid: guardianUid
            });
          }
        }

        // 1) Families (owner + child info)
        for (const f of familiesRaw) {
          const famName = this.pickLoose(f, 'Family Name', 'familyName', 'Family', 'name');
          if (!famName) continue;

          const v = getOrCreate(famName);
          v.familyName   = famName;
          v.docId        = f.id ?? v.docId;
          v.creatorName  = this.pickLoose(f, 'Name of the Creator', 'creatorName') || v.creatorName;

          const ownerName    = this.pickLoose(f, 'Parent Full Name', 'Owner Name', 'ownerName');
          const ownerContact = this.pickLoose(f, 'Parent Contact Number', 'ownerContact', 'Contact Number', 'contact');
          const ownerAvatar  = this.pickLoose(f, 'Parent Profile Picture', 'ownerProfilePicture', 'ownerAvatar');

          if (ownerName)    v.ownerName = ownerName;
          if (ownerContact) v.ownerContact = ownerContact;
          if (ownerAvatar)  v.ownerAvatar = this.cleanUrl(ownerAvatar);

          const gradeLevel     = this.pickLoose(f, 'Grade Level', 'gradeLevel', 'Grade');
          const childName      = this.pickLoose(f, 'Childs Name', 'Child Name', 'Child', 'childName');
          const childAvatar    = this.pickLoose(f, 'Child Profile Picture', 'childProfilePicture', 'childPhoto', 'childAvatar');
          const childVerified  = this.pickLoose(f, 'Child Verified', 'childVerified', 'verified');

          if (gradeLevel)  v.gradeLevel  = gradeLevel;
          if (childName)   v.childName   = childName;
          if (childAvatar) v.childAvatar = this.cleanUrl(childAvatar);
          // Set verification status - default to false if not explicitly set to true
          v.childVerified = childVerified === true || childVerified === 'true' || childVerified === 'verified';
        }

        // 2) Join requests → members (then backfill from Registerd)
        for (const j of joinsRaw) {
          const famName = (j?.familyName || '').trim();
          if (!famName) continue;

          const v = getOrCreate(famName);
          if (!v.familyName) v.familyName = famName;

          const name    = this.first(j?.requesterName);
          let   contact = this.first(j?.requesterContact);

          // avatar direct from join (many key variants)
          const rawAvatar = this.pickLoose(
            j,
            'requesterProfilePicture', 'requesterPhoto', 'requesterAvatar',
            'photoURL', 'photoUrl', 'avatar', 'profilePicture', 'profile', 'image', 'picture'
          );
          let avatar = this.cleanUrl(rawAvatar);

          // Backfill from Registerd (email → uid → name)
          const rByEmail = j?.requesterEmail ? byEmail.get(j.requesterEmail.trim().toLowerCase()) : undefined;
          const rByUid   = j?.requesterId    ? byUid.get((j.requesterId || '').trim())            : undefined;
          const rByName  = name ? byName.get(norm(name)) : undefined;
          const r        = rByEmail || rByUid || rByName;

          if (!avatar && r) avatar = regPic(r);
          if (!contact && r) contact = regContact(r);

          // Get UID for duplicate prevention
          const memberUid = this.extractMemberUid(j, r);

          if ((j?.status || '').toLowerCase() === 'approved') {
            const isParent = norm(name) === norm(this.first(v.creatorName, v.ownerName));

            // Check for duplicates by UID first, then by name
            const existingMember = v.membersApproved.find(m =>
              (memberUid && m.uid === memberUid) ||
              (!memberUid && norm(m.name) === norm(name))
            );

            if (!existingMember) {
              v.membersApproved.push({
                name,
                contact,
                role: isParent ? 'parent' : 'companion',
                avatar,
                uid: memberUid
              });
            } else {
              // Update existing member with better data if available
              if (!existingMember.avatar && avatar) existingMember.avatar = avatar;
              if (!existingMember.contact && contact) existingMember.contact = contact;
              if (!existingMember.uid && memberUid) existingMember.uid = memberUid;
            }
          } else {
            // Check for duplicates in pending members too
            const existingPending = v.membersPending.find(m =>
              (memberUid && m.uid === memberUid) ||
              (!memberUid && norm(m.name) === norm(name))
            );

            if (!existingPending) {
              v.membersPending.push({
                name,
                contact,
                role: 'pending',
                avatar,
                uid: memberUid
              });
            } else {
              // Update existing pending member with better data if available
              if (!existingPending.avatar && avatar) existingPending.avatar = avatar;
              if (!existingPending.contact && contact) existingPending.contact = contact;
              if (!existingPending.uid && memberUid) existingPending.uid = memberUid;
            }
          }
        }

        // 3) Patch owner from Registerd if still missing
        for (const v of byKey.values()) {
          if (v.ownerName) {
            const r = byName.get(norm(v.ownerName));
            if (r) {
              if (!v.ownerAvatar)  v.ownerAvatar  = regPic(r);
              if (!v.ownerContact) v.ownerContact = regContact(r);
            }
          }
        }

        // 4) Ensure owner visible as Parent (front) - with UID-based duplicate prevention
        for (const v of byKey.values()) {
          const ownerNm = this.first(v.ownerName, v.creatorName);
          if (!ownerNm) continue;

          // Get owner's UID from registered users
          const ownerReg = byName.get(norm(ownerNm));
          const ownerUid = ownerReg?.uid || '';

          // Check for existing member by UID first, then by name
          const existingMember = v.membersApproved.find(m => {
            // Match by UID if both have UIDs
            if (ownerUid && m.uid && m.uid === ownerUid) return true;
            // Match by name (case-insensitive)
            if (norm(m.name) === norm(ownerNm)) return true;
            // Match if member UID starts with 'guardian_' and owner name matches
            if (m.uid?.startsWith('guardian_') && norm(m.name) === norm(ownerNm)) return true;
            return false;
          });

          if (!existingMember) {
            v.membersApproved.unshift({
              name: ownerNm,
              contact: v.ownerContact,
              role: 'parent',
              avatar: v.ownerAvatar,
              uid: ownerUid
            });
          } else {
            // Update existing member with better data if available
            if (!existingMember.avatar && v.ownerAvatar) existingMember.avatar = v.ownerAvatar;
            if (!existingMember.contact && v.ownerContact) existingMember.contact = v.ownerContact;
            // Upgrade from guardian UID to real UID if available
            if (existingMember.uid?.startsWith('guardian_') && ownerUid) existingMember.uid = ownerUid;
            // Ensure parent role is set correctly
            if (existingMember.role !== 'parent') existingMember.role = 'parent';
          }
        }

        // 5) Process schedules and associate with families
        for (const s of schedsRaw) {
          const familyName = this.pickLoose(s, 'Family Name', 'familyName', 'Family');
          if (!familyName) continue;

          const v = byKey.get(keyOf(familyName));
          if (!v) continue;

          const childName  = this.pickLoose(s, 'Childs Name', 'Child Name', 'childName') || v.childName;
          const childGrade = this.pickLoose(s, 'Childs Grade', 'grade') || v.gradeLevel;
          const childAvatar = v.childAvatar;

          const parentName = this.pickLoose(s, 'Parent Name', 'parentName') || v.ownerName;

          const fetcherUid  = this.pickLoose(s, 'Fetcher UID', 'fetcherUid');
          const fetcherName = this.pickLoose(s, 'Companions Name', 'companionName', 'fetcherName');

          const r = fetcherUid ? byUid.get(fetcherUid) : (fetcherName ? byName.get(norm(fetcherName)) : undefined);
          const fetcherPic = regPic(r);
          const fetcherContact = regContact(r);

          const isParent =
            (!!v.ownerName && !!fetcherName && norm(parentName) === norm(fetcherName)) ||
            (!!fetcherUid && !!v.ownerName && fetcherUid === (byName.get(norm(v.ownerName))?.uid || ''));

          const schedule: ScheduleItem = {
            id: s.id || '',
            date: this.pickLoose(s, 'Date', 'date'),
            day: this.pickLoose(s, 'Days', 'day'),
            time: this.pickLoose(s, 'Time', 'time'),
            createdAt: this.toWhen(this.pickLoose(s, 'Created At', 'createdAt')),
            parentName,
            childName,
            childGrade,
            childAvatar,
            fetcherName,
            fetcherRole: isParent ? 'parent' : 'companion',
            fetcherAvatar: fetcherPic,
            fetcherContact,
            status: this.pickLoose(s, 'Status', 'status'),
          };

          v.schedules.push(schedule);
        }

        // Sort schedules by date/time (newest first)
        const toStamp = (d?: string, t?: string) => {
          const s = [d || '', t || ''].join(' ').trim();
          return new Date(s).getTime() || 0;
        };
        for (const v of byKey.values()) {
          v.schedules.sort((a, b) => toStamp(b.date, b.time) - toStamp(a.date, a.time));
        }

        return Array.from(byKey.values()).sort((a, b) => a.familyName.localeCompare(b.familyName));
      }),
      startWith([] as FamilyView[]),
      catchError((err) => {
        this.errorMsg = err?.message || 'Failed to load families.';
        return of([] as FamilyView[]);
      })
    );

    this.families$.subscribe({
      next: (families) => {
        this.loading = false;
        this.allFamilies = families;
        this.filterFamilies();
      },
      error: () => (this.loading = false),
    });
  }

  safeUrl(u?: string | null): SafeUrl | null {
    if (!u) return null;
    return this.sanitizer.bypassSecurityTrustUrl(this.cleanUrl(u));
  }

  trackByFamily = (_: number, f: FamilyView) => f.familyName;

  // Search functionality
  setupSearch() {
    this.filteredFamilies$ = this.families$;
  }

  onSearchInput(event: any) {
    this.searchTerm = event.target.value || '';
    this.filterFamilies();
  }

  filterFamilies() {
    if (!this.searchTerm.trim()) {
      this.filteredFamilies$ = of(this.allFamilies);
      return;
    }

    const term = this.searchTerm.toLowerCase().trim();
    const filtered = this.allFamilies.filter(family => {
      // Search in family name
      if (family.familyName.toLowerCase().includes(term)) return true;

      // Search in child name
      if (family.childName?.toLowerCase().includes(term)) return true;

      // Search in owner/creator name
      if (family.ownerName?.toLowerCase().includes(term)) return true;
      if (family.creatorName?.toLowerCase().includes(term)) return true;

      // Search in grade level
      if (family.gradeLevel?.toLowerCase().includes(term)) return true;

      // Search in member names
      const memberMatch = family.membersApproved.some(member =>
        member.name.toLowerCase().includes(term)
      ) || family.membersPending.some(member =>
        member.name.toLowerCase().includes(term)
      );
      if (memberMatch) return true;

      // Search in contact numbers
      if (family.ownerContact?.toLowerCase().includes(term)) return true;
      const contactMatch = family.membersApproved.some(member =>
        member.contact?.toLowerCase().includes(term)
      ) || family.membersPending.some(member =>
        member.contact?.toLowerCase().includes(term)
      );
      if (contactMatch) return true;

      return false;
    });

    this.filteredFamilies$ = of(filtered);
  }

  clearSearch() {
    this.searchTerm = '';
    this.filterFamilies();
  }

  // Child verification functionality
  async verifyChild(family: FamilyView) {
    if (!family.docId) {
      await this.showToast('Cannot verify child: Family document ID not found', 'danger');
      return;
    }

    const alert = await this.alertCtrl.create({
      header: 'Verify Child',
      message: `Are you sure you want to verify <b>${family.childName || 'this child'}</b> for the <b>${family.familyName}</b> family?`,
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        {
          text: 'Verify',
          role: 'confirm',
          handler: async () => {
            try {
              const familyRef = doc(this.firestore, 'List Of Families', family.docId!);
              await updateDoc(familyRef, {
                'Child Verified': true,
                'childVerified': true,
                'verifiedAt': new Date().toISOString(),
                'verifiedBy': 'admin' // You can replace this with actual admin user info
              });

              await this.showToast(`${family.childName || 'Child'} has been verified successfully!`, 'success');

              // Refresh the data to show updated status
              this.load();
            } catch (error: any) {
              console.error('Error verifying child:', error);
              await this.showToast(`Failed to verify child: ${error?.message || 'Unknown error'}`, 'danger');
            }
          }
        }
      ]
    });

    await alert.present();
  }

  async unverifyChild(family: FamilyView) {
    if (!family.docId) {
      await this.showToast('Cannot unverify child: Family document ID not found', 'danger');
      return;
    }

    const alert = await this.alertCtrl.create({
      header: 'Unverify Child',
      message: `Are you sure you want to remove verification for <b>${family.childName || 'this child'}</b> from the <b>${family.familyName}</b> family?`,
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        {
          text: 'Unverify',
          role: 'destructive',
          handler: async () => {
            try {
              const familyRef = doc(this.firestore, 'List Of Families', family.docId!);
              await updateDoc(familyRef, {
                'Child Verified': false,
                'childVerified': false,
                'unverifiedAt': new Date().toISOString(),
                'unverifiedBy': 'admin'
              });

              await this.showToast(`${family.childName || 'Child'} verification has been removed.`, 'warning');

              // Refresh the data to show updated status
              this.load();
            } catch (error: any) {
              console.error('Error unverifying child:', error);
              await this.showToast(`Failed to unverify child: ${error?.message || 'Unknown error'}`, 'danger');
            }
          }
        }
      ]
    });

    await alert.present();
  }

  private async showToast(message: string, color: 'success' | 'danger' | 'warning' = 'success') {
    const toast = await this.toastCtrl.create({
      message,
      duration: 3000,
      color,
      position: 'bottom'
    });
    await toast.present();
  }

  // Get upcoming schedules (not completed)
  getUpcomingSchedules(family: FamilyView): ScheduleItem[] {
    return family.schedules.filter(s => {
      const status = (s.status || '').toLowerCase();
      return status !== 'completed';
    });
  }

  // Get count of members
  getMembersCount(family: FamilyView): number {
    return family.membersApproved.length;
  }

  // Get count of upcoming schedules
  getSchedulesCount(family: FamilyView): number {
    return this.getUpcomingSchedules(family).length;
  }

  // Get count of children (usually 1, but could be more)
  getChildrenCount(family: FamilyView): number {
    return family.childName ? 1 : 0;
  }

  // Check if there are any upcoming schedules across all families
  hasAnySchedules(): boolean {
    return this.allFamilies.some((f: FamilyView) => this.getUpcomingSchedules(f).length > 0);
  }

  // Select a family to view its schedules
  selectFamily(family: FamilyView) {
    this.selectedFamily = family;
  }

  // Deselect the current family and go back to grid view
  deselectFamily() {
    this.selectedFamily = null;
  }
}
