import { Component, OnInit } from '@angular/core';
import { Router } from '@angular/router';

@Component({
  selector: 'app-sidebar',
  templateUrl: './sidebar.component.html',
  styleUrls: ['./sidebar.component.scss'],
  standalone: false,
})
export class SidebarComponent implements OnInit {
  currentRoute: string = '';

  constructor(private router: Router) {}

  ngOnInit() {
    this.currentRoute = this.router.url;
  }

  onHome() {
    this.router.navigate(['/home']);
    this.currentRoute = '/home';
  }

  onAccounts() {
    this.router.navigate(['/accounts']);
    this.currentRoute = '/accounts';
  }

  onConsentLetter() {
    this.router.navigate(['/consent-letter']);
    this.currentRoute = '/consent-letter';
  }

  onFamilyList() {
    this.router.navigate(['/family-list']);
    this.currentRoute = '/family-list';
  }

  onPanicAlert() {
    this.router.navigate(['/panic-alert']);
    this.currentRoute = '/panic-alert';
  }

  onStudents() {
    this.router.navigate(['/students']);
    this.currentRoute = '/students';
  }

  isActive(route: string): boolean {
    return this.currentRoute === route;
  }
}
