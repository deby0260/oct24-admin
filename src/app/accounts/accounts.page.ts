// accounts.page.ts
import { Component, OnInit, ViewChild, ElementRef, inject } from '@angular/core';
import {
  Firestore, collection, collectionData, query, orderBy,
  doc, updateDoc, deleteDoc, setDoc, where, getDocs
} from '@angular/fire/firestore';
import { Auth, createUserWithEmailAndPassword, updateProfile, signInWithEmailAndPassword, signOut } from '@angular/fire/auth';
import { Observable, combineLatest, of } from 'rxjs';
import { catchError, map, startWith } from 'rxjs/operators';
import { AlertController, ToastController } from '@ionic/angular';

type UserDoc = {
  id?: string;
  fullName?: string;
  email?: string;
  contactNumber?: string;
  profilePicture?: string;
  uid?: string;
  // Guardian fields
  guardianName?: string;
  guardianEmail?: string;
  guardianGmail?: string;
  gradeLevel?: string;
  idNumber?: string;
  isInFamilyList?: boolean;
  // Admin edit tracking
  editedBy?: string;
  editedAt?: string;
};
type UserRow = UserDoc & { __col: string };

@Component({
  selector: 'app-accounts',
  templateUrl: './accounts.page.html',
  styleUrls: ['./accounts.page.scss'],
  standalone: false,
})
export class AccountsPage implements OnInit {
  private firestore = inject(Firestore);
  private auth = inject(Auth);
  private alertCtrl = inject(AlertController);
  private toastCtrl = inject(ToastController);

  users$!: Observable<UserRow[]>;
  loading = true;
  errorMsg: string | null = null;
  debugMessages: string[] = [];

  // Search functionality
  searchTerm = '';
  filteredUsers: UserRow[] = [];
  allUsers: UserRow[] = [];

  // Edit modal state
  editOpen = false;
  editDraft: UserRow = { __col: 'Registerd' };
  generatedPassword: string = '';
  isVerified: boolean = false;
  verifiedStudent: any = null;

  @ViewChild('photoInput') photoInput!: ElementRef<HTMLInputElement>;

  ngOnInit() {
    this.loadUsers();
  }

  trackById = (_: number, u: UserRow) => `${u.__col}/${u.id}`;

  private stream(colName: string): Observable<UserRow[]> {
    const ref = collection(this.firestore, colName);
    const qRef = query(ref, orderBy('fullName', 'asc'));
    const familiesRef = collection(this.firestore, 'List Of Families');

    return combineLatest([
      (collectionData(qRef, { idField: 'id' }) as Observable<UserDoc[]>),
      collectionData(familiesRef) as Observable<any[]>
    ]).pipe(
      map(([users, families]) => {
        return users.map(u => {
          // Check if this guardian is in the family list
          const isInFamily = colName === 'Students' && families.some(f =>
            f.parentFullName?.toLowerCase() === u.fullName?.toLowerCase() ||
            f.parentEmail?.toLowerCase() === u.email?.toLowerCase()
          );
          return { ...u, __col: colName, isInFamilyList: isInFamily } as UserRow;
        });
      }),
      catchError(() => of([] as UserRow[]))
    );
  }

  private streamStudents(colName: string): Observable<UserRow[]> {
    const ref = collection(this.firestore, colName);
    const qRef = query(ref, orderBy('fullName', 'asc'));
    return (collectionData(qRef, { idField: 'id' }) as Observable<UserDoc[]>).pipe(
      map(arr => arr.map(u => {
        // For students, use guardianName as fullName for display
        return {
          ...u,
          fullName: u.guardianName || u.fullName,
          email: u.guardianEmail || u.guardianGmail || u.email,
          __col: colName
        } as UserRow;
      })),
      catchError(() => of([] as UserRow[]))
    );
  }

  private loadUsers() {
    const primary$ = this.stream('Registerd');   // your main collection
    const alt1$    = this.stream('Registered');  // optional
    const alt2$    = this.stream('regsiterd');   // optional
    const students$ = this.streamStudents('Students'); // Students collection

    this.users$ = combineLatest([primary$, alt1$, alt2$, students$]).pipe(
      map(([a, b, c, d]) => {
        const merged = [...a, ...b, ...c, ...d];
        this.debug(`Loaded users: Registerd=${a.length}, Registered=${b.length}, regsiterd=${c.length}, Students=${d.length}, total=${merged.length}`);
        return merged;
      }),
      startWith([] as UserRow[]),
      catchError((err) => {
        this.errorMsg = (err && err.message) || 'Failed to load users.';
        this.debug(`Error: ${this.errorMsg}`);
        return of([] as UserRow[]);
      })
    );

    this.users$.subscribe({
      next: (users) => {
        this.loading = false;
        this.allUsers = users;
        this.filterUsers();
      },
      error: () => (this.loading = false)
    });
  }

  doRefresh(ev: CustomEvent) {
    this.loading = true;
    this.loadUsers();
    setTimeout(() => (ev.target as any).complete(), 400);
  }

  shortUid(uid?: string) {
    return uid ? `${uid.slice(0, 6)}…${uid.slice(-4)}` : '';
  }

  isGuardianVerified(): boolean {
    return this.editDraft.__col === 'Students' && !!this.editDraft.isInFamilyList;
  }

  // ----- Edit flow with image support -----
  openEdit(user: UserRow) {
    this.editDraft = { ...user }; // shallow copy so we can cancel safely
    this.generatedPassword = '';
    this.isVerified = false;
    this.verifiedStudent = null;
    this.editOpen = true;
  }
  closeEdit() {
    this.editOpen = false;
    this.generatedPassword = '';
    this.isVerified = false;
    this.verifiedStudent = null;
  }

  triggerPhotoPicker() {
    if (this.photoInput) this.photoInput.nativeElement.click();
  }

  onPhotoSelected(ev: Event) {
    const input = ev.target as HTMLInputElement;
    const file = input.files && input.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result as string; // "data:image/..;base64,..."
      this.editDraft.profilePicture = dataUrl;
    };
    reader.readAsDataURL(file);
    input.value = ''; // reset so same file can be selected again if needed
  }

  removePhoto() {
    this.editDraft.profilePicture = '';
  }

  // Generate random password
  generatePassword() {
    const length = 12;
    const charset = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*';
    let password = '';
    for (let i = 0; i < length; i++) {
      password += charset.charAt(Math.floor(Math.random() * charset.length));
    }
    this.generatedPassword = password;
    this.toast(`Password generated: ${password}`);
  }

  // Copy password to clipboard
  copyPassword() {
    if (this.generatedPassword) {
      navigator.clipboard.writeText(this.generatedPassword);
      this.toast('Password copied to clipboard');
    }
  }

  // Verify parent with student ID
  verifyParent() {
    try {
      // Get the student ID from the guardian's contact info
      const studentId = this.editDraft.idNumber;

      if (!studentId) {
        this.toast('No student ID found for this guardian', 'warning');
        return;
      }

      // Search for the student in the Students collection
      const studentsRef = collection(this.firestore, 'Students');
      const q = query(studentsRef, orderBy('idNumber', 'asc'));

      collectionData(q, { idField: 'id' }).subscribe({
        next: (students: any[]) => {
          const student = students.find(s => s.idNumber === studentId);

          if (student) {
            this.isVerified = true;
            this.verifiedStudent = student;
            this.toast(`✓ Child Verified! ${student.fullName}`, 'success');
          } else {
            this.toast('Student ID not found', 'danger');
            this.isVerified = false;
            this.verifiedStudent = null;
          }
        },
        error: (e: any) => {
          this.toast(`Verification failed: ${e?.message || e}`, 'danger');
          this.isVerified = false;
          this.verifiedStudent = null;
        }
      });
    } catch (e: any) {
      this.toast(`Verification failed: ${e?.message || e}`, 'danger');
    }
  }

  async saveEdit() {
    try {
      if (!this.editDraft.id) throw new Error('Missing document id');

      const sharedPassword = this.generateRandomPassword();
      let sharedUid: string | null = null;

      // Update user in their collection
      const ref = doc(this.firestore, this.editDraft.__col, this.editDraft.id);

      // Prepare update data based on user type
      const updateData: any = {
        // Add admin edit tracking
        editedBy: 'admin',
        editedAt: new Date().toISOString(),
      };

      // For Students (children), save to child fields
      if (this.editDraft.__col === 'Students') {
        updateData.childName = this.editDraft.fullName ?? null;
        updateData.childsName = this.editDraft.fullName ?? null;
        updateData.childEmail = this.editDraft.email ?? null;
        updateData.childContactNumber = this.editDraft.contactNumber ?? null;
        updateData.childProfilePicture = this.editDraft.profilePicture ?? null;

        // Also save guardian info to parent fields if available
        if (this.editDraft.guardianName) {
          updateData.parentFullName = this.editDraft.guardianName;
          updateData.nameOfTheCreator = this.editDraft.guardianName;
          // Extract last name for familyName
          const parts = this.editDraft.guardianName.trim().split(' ');
          updateData.familyName = parts.length > 1 ? parts[parts.length - 1] : this.editDraft.guardianName;
        }
        if (this.editDraft.guardianEmail) {
          updateData.parentEmail = this.editDraft.guardianEmail;
        }
        if (this.editDraft.contactNumber) {
          updateData.parentContactNumber = this.editDraft.contactNumber;
        }
      } else {
        // For regular users, save to their own fields
        updateData.fullName = this.editDraft.fullName ?? null;
        updateData.email = this.editDraft.email ?? null;
        updateData.contactNumber = this.editDraft.contactNumber ?? null;
        updateData.profilePicture = this.editDraft.profilePicture ?? null;
      }

      await updateDoc(ref, updateData);

      // Save email to Firebase Authentication database FIRST to get the Firebase Auth UID
      // For Students (children), save the GUARDIAN email
      // For other users, save their own email
      if (this.editDraft.__col === 'Students') {
        // This is a child - save guardian's email and name
        if (this.editDraft.guardianEmail) {
          sharedUid = await this.saveEmailToAuthDatabase(
            this.editDraft.guardianEmail,
            this.editDraft.guardianName || this.editDraft.fullName,
            sharedPassword
          );
        }
      } else {
        // This is a regular user - save their own email
        if (this.editDraft.email) {
          sharedUid = await this.saveEmailToAuthDatabase(
            this.editDraft.email,
            this.editDraft.fullName,
            sharedPassword
          );
        }
      }

      // If we got a UID from Firebase Auth, update the student record with it
      if (sharedUid) {
        await updateDoc(ref, { uid: sharedUid });
      }

      // If this is a Student, save guardian info to Registerd collection with Firebase Auth UID
      if (this.editDraft.__col === 'Students' && this.editDraft.guardianEmail && sharedUid) {
        await this.saveGuardianToRegisterd(sharedUid, sharedPassword);
      }

      // If this is a verified guardian/child, save to List Of Families with Firebase Auth UID
      if (this.editDraft.__col === 'Students' && this.isVerified && this.verifiedStudent && sharedUid) {
        await this.saveFamilyRecord(sharedUid, sharedPassword);
      }

      this.toast('User updated');
      this.debug(`Updated ${this.editDraft.id} in ${this.editDraft.__col}`);
      this.closeEdit();
    } catch (e: any) {
      this.toast(`Update failed: ${e?.message || e}`, 'danger');
      this.debug(`Update error: ${e?.message || e}`);
    }
  }

  private async saveFamilyRecord(sharedUid: string, sharedPassword: string) {
    try {
      // Extract last name from guardian name
      const getLastName = (fullName?: string): string => {
        if (!fullName) return '';
        const parts = fullName.trim().split(' ');
        return parts.length > 1 ? parts[parts.length - 1] : fullName;
      };

      // Create family record with CHILD info in child fields and PARENT info in parent fields
      // Using shared UID and password
      const familyRecord = {
        // CHILD INFORMATION
        childName: this.verifiedStudent.fullName,
        childProfilePicture: this.verifiedStudent.profilePicture || '',
        childVerified: true,
        childsName: this.verifiedStudent.fullName,
        gradeLevel: this.verifiedStudent.gradeLevel || '',

        // PARENT/GUARDIAN INFORMATION
        familyName: getLastName(this.editDraft.guardianName || this.editDraft.fullName),
        nameOfTheCreator: this.editDraft.guardianName || this.editDraft.fullName,
        parentContactNumber: this.editDraft.guardianEmail ? this.editDraft.contactNumber || '' : this.editDraft.contactNumber || '',
        parentEmail: this.editDraft.guardianEmail || this.editDraft.email || '',
        parentFullName: this.editDraft.guardianName || this.editDraft.fullName,
        parentProfilePicture: this.editDraft.profilePicture || '',

        // METADATA
        dateCreated: new Date().toISOString(),
        role: 'owner',
        uid: sharedUid,
        password: sharedPassword,
        verifiedAt: new Date().toISOString(),
        verifiedBy: 'admin'
      };

      // Save to List Of Families collection
      const familiesRef = collection(this.firestore, 'List Of Families');
      const familyDocRef = doc(familiesRef, sharedUid);
      await setDoc(familyDocRef, familyRecord);

      this.toast(`Family record created with UID: ${sharedUid}`, 'success');
      this.debug(`Family record saved: ${sharedUid}`);
    } catch (e: any) {
      this.toast(`Failed to save family record: ${e?.message || e}`, 'warning');
      this.debug(`Family record error: ${e?.message || e}`);
    }
  }

  private async saveGuardianToRegisterd(sharedUid: string, sharedPassword: string) {
    try {
      if (!this.editDraft.guardianEmail) return;

      // Extract last name from guardian name
      const getLastName = (fullName?: string): string => {
        if (!fullName) return '';
        const parts = fullName.trim().split(' ');
        return parts.length > 1 ? parts[parts.length - 1] : fullName;
      };

      // Create guardian record for Registerd collection using shared UID and password
      const guardianRecord = {
        contactNumber: this.editDraft.contactNumber || '',
        email: this.editDraft.guardianEmail,
        familyName: getLastName(this.editDraft.guardianName || ''),
        familyRole: 'parent',
        fullName: this.editDraft.guardianName || '',
        joinedAt: new Date().toISOString(),
        password: sharedPassword,
        passwordConfirmation: sharedPassword,
        profilePicture: this.editDraft.profilePicture || '',
        uid: sharedUid,
        role: 'parent'
      };

      // Save to Registerd collection
      const registerdRef = collection(this.firestore, 'Registerd');
      const guardianDocRef = doc(registerdRef, sharedUid);
      await setDoc(guardianDocRef, guardianRecord);

      this.toast(`Guardian saved to Registerd collection`, 'success');
      this.debug(`Guardian saved to Registerd: ${sharedUid}`);
    } catch (e: any) {
      this.debug(`Failed to save guardian to Registerd: ${e?.message || e}`);
      // Don't throw - this is a secondary operation
    }
  }

  private generateRandomUid(): string {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    let uid = '';
    for (let i = 0; i < 28; i++) {
      uid += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return uid;
  }

  private generateRandomPassword(): string {
    const length = 12;
    const charset = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*';
    let password = '';
    for (let i = 0; i < length; i++) {
      password += charset.charAt(Math.floor(Math.random() * charset.length));
    }
    return password;
  }

  private async saveEmailToAuthDatabase(email: string, displayName?: string, password?: string): Promise<string | null> {
    try {
      if (!email) return null; // Skip if no email provided

      // Use provided password or generate a new one
      const tempPassword = password || this.generateRandomPassword();

      // Try to create a new Firebase Authentication user
      try {
        const userCredential = await createUserWithEmailAndPassword(this.auth, email, tempPassword);
        const firebaseUid = userCredential.user.uid;
        this.debug(`Firebase Auth user created: ${email} with UID: ${firebaseUid}`);

        // Update the user's display name if provided
        if (displayName) {
          await updateProfile(userCredential.user, { displayName: displayName });
        }

        // Also save to Firestore for reference
        const authEmailRef = collection(this.firestore, 'UserEmails');
        const emailDocRef = doc(authEmailRef, firebaseUid);

        await setDoc(emailDocRef, {
          email: email,
          displayName: displayName || '',
          uid: firebaseUid,
          tempPassword: tempPassword,
          savedAt: new Date().toISOString(),
          savedBy: 'admin'
        }, { merge: true });

        this.toast(`User created in Firebase Auth: ${email}`, 'success');
        return firebaseUid; // Return the Firebase Auth UID
      } catch (authError: any) {
        // If user already exists, retrieve their UID from Firebase Auth
        if (authError.code === 'auth/email-already-in-use') {
          this.debug(`Email already exists in Firebase Auth: ${email}`);

          // Try to get the existing user's UID by querying UserEmails collection
          try {
            const authEmailRef = collection(this.firestore, 'UserEmails');
            const q = query(authEmailRef, where('email', '==', email));
            const querySnapshot = await getDocs(q);

            if (!querySnapshot.empty) {
              const existingUid = querySnapshot.docs[0].data()['uid'];
              this.debug(`Found existing user UID: ${existingUid}`);
              return existingUid;
            }
          } catch (queryError) {
            this.debug(`Could not query existing user: ${queryError}`);
          }

          return null;
        } else {
          throw authError;
        }
      }
    } catch (e: any) {
      this.debug(`Failed to save email to auth database: ${e?.message || e}`);
      this.toast(`Auth error: ${e?.message || e}`, 'warning');
      return null;
    }
  }

  // ----- Delete -----
  async deleteUser(user: UserRow) {
    const alert = await this.alertCtrl.create({
      header: 'Delete User',
      message: `Are you sure you want to delete <b>${user.fullName || user.email || 'this user'}</b>? This cannot be undone.`,
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        {
          text: 'Delete',
          role: 'destructive',
          handler: async () => {
            try {
              if (!user.id) throw new Error('Missing document id');
              const ref = doc(this.firestore, user.__col, user.id);
              await deleteDoc(ref);
              this.toast('User deleted');
              this.debug(`Deleted ${user.id} from ${user.__col}`);
            } catch (e: any) {
              this.toast(`Delete failed: ${e?.message || e}`, 'danger');
              this.debug(`Delete error: ${e?.message || e}`);
            }
          }
        }
      ]
    });
    await alert.present();
  }

  // Search functionality
  onSearchInput(event: any) {
    this.searchTerm = event.target.value;
    this.filterUsers();
  }

  filterUsers() {
    if (!this.searchTerm || this.searchTerm.trim() === '') {
      this.filteredUsers = [...this.allUsers];
      return;
    }

    const term = this.searchTerm.toLowerCase().trim();
    this.filteredUsers = this.allUsers.filter(user => {
      const fullName = (user.fullName || '').toLowerCase();
      const email = (user.email || '').toLowerCase();
      const contactNumber = (user.contactNumber || '').toLowerCase();
      const uid = (user.uid || '').toLowerCase();

      return fullName.includes(term) ||
             email.includes(term) ||
             contactNumber.includes(term) ||
             uid.includes(term);
    });
  }

  clearSearch() {
    this.searchTerm = '';
    this.filterUsers();
  }

  // helpers
  private async toast(message: string, color: 'primary'|'success'|'warning'|'danger'|'medium' = 'success') {
    const t = await this.toastCtrl.create({ message, duration: 1600, color, position: 'bottom' });
    await t.present();
  }
  private debug(msg: string) {
    const t = new Date().toLocaleTimeString();
    this.debugMessages.unshift(`[${t}] ${msg}`);
  }
}
