import { Component } from '@angular/core';
import { Router } from '@angular/router';
import { ToastController } from '@ionic/angular';

@Component({
  selector: 'app-login',
  templateUrl: './login.page.html',
  styleUrls: ['./login.page.scss'],
  standalone: false,
})
export class LoginPage {
  email = '';
  password = '';

  constructor(private router: Router, private toast: ToastController) {}

  async onLogin() {
    if (this.email.trim().toLowerCase() === 'admin' && this.password === 'admin') {
      this.router.navigateByUrl('/home', { replaceUrl: true });
      return;
    }
    const t = await this.toast.create({
      message: 'Invalid email or password.',
      duration: 2000,
      color: 'danger',
      position: 'bottom',
    });
    t.present();
  }

  async onForgot(ev?: Event) {
    ev?.preventDefault();
    const t = await this.toast.create({
      message: 'Forgot password is not implemented in this demo.',
      duration: 2000,
      color: 'medium',
      position: 'bottom',
    });
    t.present();
  }

  async onRegister() {
    const t = await this.toast.create({
      message: 'Register is not implemented in this demo.',
      duration: 2000,
      color: 'medium',
      position: 'bottom',
    });
    t.present();
  }
}
