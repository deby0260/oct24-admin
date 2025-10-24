import { Component, OnInit, ViewChild, ElementRef, inject } from '@angular/core';
import {
  Firestore, collection, collectionData, query, orderBy,
  doc, setDoc, deleteDoc, writeBatch
} from '@angular/fire/firestore';
import { Observable, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';
import { AlertController, ToastController } from '@ionic/angular';

type Student = {
  id?: string;
  name?: string;
  grade?: string;
  studentId?: string;
  email?: string;
  contactNumber?: string;
  avatar?: string;
  profilePicture?: string;
  createdAt?: any;
  // New fields from CSV import
  fullName?: string;
  gradeLevel?: string;
  idNumber?: string;
  guardianName?: string;
  guardianEmail?: string;
  guardianContact?: string;
  guardianGmail?: string;
};

@Component({
  selector: 'app-students',
  templateUrl: './students.page.html',
  styleUrls: ['./students.page.scss'],
  standalone: false,
})
export class StudentsPage implements OnInit {
  private firestore = inject(Firestore);
  private alertCtrl = inject(AlertController);
  private toastCtrl = inject(ToastController);

  students$!: Observable<Student[]>;
  loading = true;
  errorMsg: string | null = null;

  // Search functionality
  searchTerm = '';
  filteredStudents: Student[] = [];
  allStudents: Student[] = [];

  // Edit modal state
  editOpen = false;
  editDraft: Student = {};

  @ViewChild('csvInput') csvInput!: ElementRef<HTMLInputElement>;
  @ViewChild('photoInput') photoInput!: ElementRef<HTMLInputElement>;

  ngOnInit() {
    this.loadStudents();
  }

  trackById = (_: number, s: Student) => s.id || '';

  private loadStudents() {
    const ref = collection(this.firestore, 'Students');
    // Don't use orderBy to avoid issues with missing fields
    this.students$ = (collectionData(ref, { idField: 'id' }) as Observable<Student[]>).pipe(
      map(arr => {
        // Sort by fullName or name
        const sorted = arr.sort((a, b) => {
          const nameA = (a.fullName || a.name || '').toLowerCase();
          const nameB = (b.fullName || b.name || '').toLowerCase();
          return nameA.localeCompare(nameB);
        });
        this.allStudents = sorted;
        this.filteredStudents = sorted;
        this.loading = false;
        return sorted;
      }),
      catchError(err => {
        console.error('Error loading students:', err);
        this.errorMsg = 'Failed to load students';
        this.loading = false;
        return of([] as Student[]);
      })
    );

    // Subscribe to the observable to trigger the loading
    this.students$.subscribe({
      next: (students) => {
        console.log('Students loaded:', students.length);
      },
      error: (err) => {
        console.error('Error in students subscription:', err);
        this.loading = false;
      }
    });
  }

  onSearch(event: any) {
    const term = (event.target.value || '').toLowerCase();
    this.searchTerm = term;
    this.filteredStudents = this.allStudents.filter(s => {
      const fullName = (s.fullName || s.name || '').toLowerCase();
      const studentId = (s.idNumber || s.studentId || '').toLowerCase();
      const grade = (s.gradeLevel || s.grade || '').toLowerCase();
      const guardianName = (s.guardianName || '').toLowerCase();

      return fullName.includes(term) ||
             studentId.includes(term) ||
             grade.includes(term) ||
             guardianName.includes(term);
    });
  }

  onImportCSV() {
    this.csvInput.nativeElement.click();
  }

  async onCSVSelected(event: any) {
    const file = event.target.files?.[0];
    if (!file) return;

    try {
      const text = await file.text();
      const students = this.parseCSV(text);
      
      if (students.length === 0) {
        const toast = await this.toastCtrl.create({
          message: 'No valid student records found in CSV',
          duration: 2000,
          color: 'warning',
          position: 'bottom',
        });
        await toast.present();
        return;
      }

      await this.saveStudentsToFirebase(students);
      
      const toast = await this.toastCtrl.create({
        message: `Successfully imported ${students.length} students`,
        duration: 2000,
        color: 'success',
        position: 'bottom',
      });
      await toast.present();

      this.loadStudents();
    } catch (error) {
      console.error('Error importing CSV:', error);
      const toast = await this.toastCtrl.create({
        message: 'Error importing CSV file',
        duration: 2000,
        color: 'danger',
        position: 'bottom',
      });
      await toast.present();
    }
  }

  private parseCSV(text: string): Student[] {
    const lines = text.trim().split('\n');
    if (lines.length < 2) return [];

    // Normalize headers: lowercase and remove extra spaces
    const headers = lines[0].split(',').map(h => h.trim().toLowerCase().replace(/\s+/g, ''));
    const students: Student[] = [];

    for (let i = 1; i < lines.length; i++) {
      const values = lines[i].split(',').map(v => v.trim());
      if (values.length < 2 || !values[0]) continue;

      const student: Student = {};
      headers.forEach((header, idx) => {
        const value = values[idx] || '';

        // Guardian fields (check these FIRST to avoid conflicts)
        if (header.includes('guardianname')) {
          student.guardianName = value;
        }
        else if (header.includes('guardianemail') || header.includes('guardiangmail') || header.includes('guardianmail')) {
          student.guardianEmail = value;
          student.guardianGmail = value;
        }
        else if (header.includes('guardiancontact') || header.includes('guardiannumber')) {
          student.guardianContact = value;
        }

        // Student fields
        else if (header.includes('fullname') || header === 'name' || header.includes('studentname')) {
          student.fullName = value;
          student.name = value;
        }
        else if (header.includes('gradelevel') || header === 'grade' || header === 'class') {
          student.gradeLevel = value;
          student.grade = value;
        }
        else if (header.includes('idnumber') || header === 'id' || header.includes('studentid')) {
          student.idNumber = value;
          student.studentId = value;
        }
        else if (header === 'email') {
          student.email = value;
        }
        else if (header.includes('contact') || header === 'phone') {
          // If not already set by guardian contact, use this as contact number
          if (!student.contactNumber) {
            student.contactNumber = value;
          }
        }

        // Profile picture
        else if (header.includes('profilepicture') || header.includes('picture') || header.includes('photo') || header.includes('image')) {
          student.profilePicture = value;
          student.avatar = value;
        }
      });

      if (student.name || student.fullName) {
        student.id = `student_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
        student.createdAt = new Date();
        students.push(student);
      }
    }

    return students;
  }

  private async saveStudentsToFirebase(students: Student[]) {
    const batch = writeBatch(this.firestore);
    const studentsRef = collection(this.firestore, 'Students');
    const studentDataRef = collection(this.firestore, 'StudentData');

    students.forEach(student => {
      // Sync contactNumber with guardianContact
      if (student.guardianContact && !student.contactNumber) {
        student.contactNumber = student.guardianContact;
      }

      // Save to Students collection - filter out undefined values
      const studentData: any = {};
      Object.keys(student).forEach(key => {
        if (student[key as keyof Student] !== undefined && student[key as keyof Student] !== null && student[key as keyof Student] !== '') {
          studentData[key] = student[key as keyof Student];
        }
      });

      const docRef = doc(studentsRef, student.id!);
      batch.set(docRef, studentData);

      // Also save to StudentData collection for family list integration - filter out undefined values
      const dataDocRef = doc(studentDataRef, student.id!);
      const studentDataObj: any = {
        id: student.id,
      };

      // Only add fields that have values
      if (student.fullName || student.name) studentDataObj.fullName = student.fullName || student.name;
      if (student.gradeLevel || student.grade) studentDataObj.gradeLevel = student.gradeLevel || student.grade;
      if (student.idNumber || student.studentId) studentDataObj.idNumber = student.idNumber || student.studentId;
      if (student.profilePicture || student.avatar) studentDataObj.profilePicture = student.profilePicture || student.avatar;
      if (student.guardianName) studentDataObj.guardianName = student.guardianName;
      if (student.guardianEmail || student.guardianGmail) studentDataObj.guardianEmail = student.guardianEmail || student.guardianGmail;
      if (student.guardianContact) studentDataObj.guardianContact = student.guardianContact;
      if (student.email) studentDataObj.email = student.email;
      if (student.contactNumber) studentDataObj.contactNumber = student.contactNumber;
      if (student.createdAt) studentDataObj.createdAt = student.createdAt;

      batch.set(dataDocRef, studentDataObj);
    });

    await batch.commit();
  }

  async onEdit(student: Student) {
    this.editDraft = { ...student };
    this.editOpen = true;
  }



  async onDelete(student: Student) {
    const alert = await this.alertCtrl.create({
      header: 'Delete Student',
      message: `Are you sure you want to delete ${student.name}?`,
      buttons: [
        {
          text: 'Cancel',
          role: 'cancel',
        },
        {
          text: 'Delete',
          role: 'destructive',
          handler: async () => {
            try {
              const ref = doc(this.firestore, 'Students', student.id!);
              await deleteDoc(ref);
              
              const toast = await this.toastCtrl.create({
                message: 'Student deleted successfully',
                duration: 2000,
                color: 'success',
                position: 'bottom',
              });
              await toast.present();

              this.loadStudents();
            } catch (error) {
              console.error('Error deleting student:', error);
              const toast = await this.toastCtrl.create({
                message: 'Error deleting student',
                duration: 2000,
                color: 'danger',
                position: 'bottom',
              });
              await toast.present();
            }
          },
        },
      ],
    });

    await alert.present();
  }

  onCloseEdit() {
    this.editOpen = false;
    this.editDraft = {};
  }
}

